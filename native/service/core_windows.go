//go:build windows

package main

import (
	"context"
	"io"
	"net"
	"os"
	"path/filepath"
	"runtime"
	"time"
	"unicode/utf16"
	"unsafe"

	"golang.org/x/sys/windows"
)

const (
	// PROC_THREAD_ATTRIBUTE_JOB_LIST, supported by Windows 10 and newer.
	jobListAttribute = 0x0002000D
	maxCoreFrame     = 64 * 1024
)

func invokeCore(ctx context.Context, pipe net.Conn, executable string, config []byte) {
	job, err := newCoreJob()
	if err != nil {
		_ = reply(pipe, 31)
		return
	}
	defer windows.CloseHandle(job)
	process, input, output, err := startCoreProcess(executable, job)
	if err != nil {
		_ = reply(pipe, 31)
		return
	}
	defer windows.CloseHandle(process)
	defer input.Close()
	defer output.Close()

	if reply(pipe, 0) != nil {
		_ = windows.TerminateJobObject(job, 1)
		_, _ = windows.WaitForSingleObject(process, windows.INFINITE)
		return
	}
	inputDone := make(chan struct{})
	go func() {
		defer close(inputDone)
		_, _ = input.Write(config)
		_ = input.Close()
	}()
	outputDone := make(chan struct{})
	go func() {
		defer close(outputDone)
		buffer := make([]byte, maxCoreFrame)
		defer clear(buffer)
		for {
			n, err := output.Read(buffer)
			if n > 0 {
				_ = pipe.SetWriteDeadline(time.Now().Add(3 * time.Second))
				if reply(pipe, uint32(n)) != nil || writeAll(pipe, buffer[:n]) != nil {
					_ = windows.TerminateJobObject(job, 1)
					return
				}
			}
			if err != nil {
				return
			}
		}
	}()
	wait := make(chan struct{})
	go func() {
		defer close(wait)
		_, _ = windows.WaitForSingleObject(process, windows.INFINITE)
	}()
	select {
	case <-ctx.Done():
		_ = windows.TerminateJobObject(job, 1)
		<-wait
	case <-wait:
	}
	<-inputDone
	<-outputDone
	var code uint32 = 1
	_ = windows.GetExitCodeProcess(process, &code)
	_ = pipe.SetWriteDeadline(time.Now().Add(3 * time.Second))
	if reply(pipe, 0) == nil {
		_ = reply(pipe, code)
	}
}

func startCoreProcess(executable string, job windows.Handle) (windows.Handle, *os.File, *os.File, error) {
	var readConfig, writeConfig, readOutput, writeOutput windows.Handle
	handles := []*windows.Handle{&readConfig, &writeConfig, &readOutput, &writeOutput}
	defer func() {
		for _, handle := range handles {
			if *handle != 0 {
				_ = windows.CloseHandle(*handle)
			}
		}
	}()
	security := windows.SecurityAttributes{Length: uint32(unsafe.Sizeof(windows.SecurityAttributes{})), InheritHandle: 1}
	if err := windows.CreatePipe(&readConfig, &writeConfig, &security, 0); err != nil {
		return 0, nil, nil, err
	}
	if err := windows.CreatePipe(&readOutput, &writeOutput, &security, 0); err != nil {
		return 0, nil, nil, err
	}
	attributes, err := windows.NewProcThreadAttributeList(2)
	if err != nil {
		return 0, nil, nil, err
	}
	defer attributes.Delete()
	inherited := [2]windows.Handle{readConfig, writeOutput}
	if err := attributes.Update(windows.PROC_THREAD_ATTRIBUTE_HANDLE_LIST, unsafe.Pointer(&inherited[0]), unsafe.Sizeof(inherited)); err != nil {
		return 0, nil, nil, err
	}
	if err := attributes.Update(jobListAttribute, unsafe.Pointer(&job), unsafe.Sizeof(job)); err != nil {
		return 0, nil, nil, err
	}
	exe, err := windows.UTF16PtrFromString(executable)
	if err != nil {
		return 0, nil, nil, err
	}
	args, err := windows.UTF16PtrFromString(windows.ComposeCommandLine([]string{executable, "run", "-format", "json", "-config", "stdin:"}))
	if err != nil {
		return 0, nil, nil, err
	}
	dir, err := windows.UTF16PtrFromString(filepath.Dir(executable))
	if err != nil {
		return 0, nil, nil, err
	}
	env := utf16.Encode([]rune("LEVIK_PRIVILEGED_SERVICE=1\x00SystemRoot=" + os.Getenv("SystemRoot") +
		"\x00WINDIR=" + os.Getenv("WINDIR") + "\x00XRAY_LOCATION_ASSET=" + filepath.Dir(executable) + "\x00\x00"))
	startup := windows.StartupInfoEx{
		StartupInfo: windows.StartupInfo{
			Cb: uint32(unsafe.Sizeof(windows.StartupInfoEx{})), Flags: windows.STARTF_USESTDHANDLES,
			StdInput: readConfig, StdOutput: writeOutput, StdErr: writeOutput,
		},
		ProcThreadAttributeList: attributes.List(),
	}
	var launched windows.ProcessInformation
	err = windows.CreateProcess(exe, args, nil, nil, true,
		windows.EXTENDED_STARTUPINFO_PRESENT|windows.CREATE_NO_WINDOW|windows.CREATE_UNICODE_ENVIRONMENT,
		&env[0], dir, &startup.StartupInfo, &launched)
	runtime.KeepAlive(inherited)
	runtime.KeepAlive(job)
	if err != nil {
		return 0, nil, nil, err
	}
	_ = windows.CloseHandle(launched.Thread)
	in := os.NewFile(uintptr(writeConfig), "config")
	out := os.NewFile(uintptr(readOutput), "output")
	writeConfig, readOutput = 0, 0
	return launched.Process, in, out, nil
}

func writeAll(writer io.Writer, bytes []byte) error {
	for len(bytes) != 0 {
		n, err := writer.Write(bytes)
		if err != nil {
			return err
		}
		if n == 0 {
			return io.ErrShortWrite
		}
		bytes = bytes[n:]
	}
	return nil
}
