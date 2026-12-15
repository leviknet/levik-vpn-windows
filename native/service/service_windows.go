//go:build windows

package main

import (
	"context"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"time"
	"unsafe"

	"github.com/Microsoft/go-winio"
	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
	"golang.org/x/sys/windows/svc"
	"golang.org/x/sys/windows/svc/mgr"
)

const (
	serviceName = "LevikVpnNetwork"
	pipeName    = `\\.\pipe\LevikVpnNetwork.v1`
	// Interactive clients may transfer data but cannot create pipe instances.
	pipeAccess   = windows.FILE_READ_DATA | windows.FILE_WRITE_DATA | windows.FILE_READ_ATTRIBUTES | windows.SYNCHRONIZE
	pipeSecurity = "D:P(D;;GA;;;NU)(A;;GA;;;SY)(A;;GA;;;BA)(A;;0x100083;;;IU)"
	maxRequest   = 2_000_000
)

type command byte

const (
	checkService command = iota + 1
	startCore
	guardStatus
	guardEnable
	guardAllowTunnel
	guardDisable
	dnsEnable
	dnsDisable
	stopCore
)

var operations = map[string]command{
	"check":              checkService,
	"core":               startCore,
	"guard-status":       guardStatus,
	"guard-enable":       guardEnable,
	"guard-allow-tunnel": guardAllowTunnel,
	"guard-disable":      guardDisable,
	"dns-enable":         dnsEnable,
	"dns-disable":        dnsDisable,
	"core-stop":          stopCore,
}

type descriptor interface{ Fd() uintptr }

type installation struct {
	gui, core, helper, tuic, trustTunnel string
}

func installedFiles() (installation, error) {
	binary, err := os.Executable()
	if err != nil {
		return installation{}, err
	}
	key, err := registry.OpenKey(registry.LOCAL_MACHINE, `SOFTWARE\Microsoft\Windows\CurrentVersion`, registry.QUERY_VALUE|registry.WOW64_64KEY)
	if err != nil {
		return installation{}, err
	}
	programFiles, _, err := key.GetStringValue("ProgramFilesDir")
	_ = key.Close()
	if err != nil {
		return installation{}, err
	}
	resources := filepath.Dir(filepath.Dir(binary))
	root := filepath.Dir(resources)
	if !filepath.IsAbs(programFiles) || !strings.EqualFold(root, filepath.Join(programFiles, "Levik VPN")) ||
		!strings.EqualFold(filepath.Base(resources), "resources") ||
		!strings.EqualFold(filepath.Base(filepath.Dir(binary)), "kill-switch") ||
		!strings.EqualFold(filepath.Base(binary), "levik-vpn-service.exe") {
		return installation{}, errors.New("invalid installation")
	}
	files := installation{
		gui:         filepath.Join(root, "Levik VPN.exe"),
		core:        filepath.Join(resources, "xray", "xray.exe"),
		helper:      filepath.Join(resources, "kill-switch", "levik-kill-switch.exe"),
		tuic:        filepath.Join(resources, "singbox", "sing-box.exe"),
		trustTunnel: filepath.Join(resources, "trusttunnel", "sing-box.exe"),
	}
	// Neither the installed program nor its dependencies may be reparse points.
	for _, path := range []string{binary, files.gui, files.core, files.helper, files.tuic, files.trustTunnel} {
		canonical, err := filepath.EvalSymlinks(path)
		if err != nil || !strings.EqualFold(canonical, path) {
			return installation{}, errors.New("invalid installed executable")
		}
	}
	if err := verifyProtectedTree(root); err != nil {
		return installation{}, err
	}
	return files, nil
}

func main() {
	if len(os.Args) == 1 {
		files, err := installedFiles()
		if err == nil {
			err = svc.Run(serviceName, &broker{files: files})
		}
		if err != nil {
			fmt.Fprintln(os.Stderr, "Levik VPN network service could not start")
			os.Exit(1)
		}
		return
	}
	if len(os.Args) != 2 {
		os.Exit(87)
	}
	if os.Args[1] == "install" || os.Args[1] == "uninstall" {
		if code, err := registerService(os.Args[1] == "install"); err != nil {
			fmt.Fprintln(os.Stderr, "Не удалось настроить службу Levik VPN, код", code)
			os.Exit(code)
		}
		return
	}
	op, ok := operations[os.Args[1]]
	if !ok {
		os.Exit(87)
	}
	code := send(op)
	if op == checkService && code != 0 {
		// The pipe failure alone cannot distinguish a missing service from a
		// stopped or unreachable one. Only the local app reads this fixed label.
		fmt.Println(serviceDiagnostic(queryServiceStatus()))
	}
	os.Exit(code)
}

func send(op command) int {
	guard := op >= guardStatus && op <= guardDisable
	pipeFailure := func(stage string) int {
		if guard {
			fmt.Println(stage)
		}
		return 31
	}
	var payload []byte
	if op == startCore {
		var err error
		payload, err = io.ReadAll(io.LimitReader(os.Stdin, maxRequest+1))
		if err != nil || len(payload) == 0 || len(payload) > maxRequest {
			return 87
		}
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	pipe, err := winio.DialPipeAccess(ctx, pipeName, pipeAccess)
	if err != nil {
		fmt.Fprintln(os.Stderr, "Служба VPN недоступна")
		return 1062
	}
	defer pipe.Close()
	if !isServicePipe(pipe) {
		fmt.Fprintln(os.Stderr, "Не удалось подтвердить службу VPN")
		return 5
	}
	if err := pipe.SetDeadline(time.Now().Add(20 * time.Second)); err != nil {
		return pipeFailure("pipe_deadline")
	}
	var header [5]byte
	header[0] = byte(op)
	binary.LittleEndian.PutUint32(header[1:], uint32(len(payload)))
	if _, err := pipe.Write(header[:]); err != nil {
		return pipeFailure("pipe_write")
	}
	if len(payload) > 0 {
		_, err := pipe.Write(payload)
		clear(payload)
		if err != nil {
			return 31
		}
	}
	var status [4]byte
	if _, err := io.ReadFull(pipe, status[:]); err != nil {
		return pipeFailure("pipe_read")
	}
	code := int(binary.LittleEndian.Uint32(status[:]))
	if guard && (code == 31 || code == 1) {
		fmt.Println(guardDiagnostic(pipe))
	}
	if code == 0 && op == startCore {
		if pipe.SetDeadline(time.Time{}) != nil {
			return 31
		}
		return streamCore(pipe)
	}
	return code
}

func streamCore(pipe net.Conn) int {
	var frame [4]byte
	buffer := make([]byte, maxCoreFrame)
	for {
		if _, err := io.ReadFull(pipe, frame[:]); err != nil {
			return 31
		}
		length := binary.LittleEndian.Uint32(frame[:])
		if length == 0 {
			if _, err := io.ReadFull(pipe, frame[:]); err != nil {
				return 31
			}
			return int(binary.LittleEndian.Uint32(frame[:]))
		}
		if length > maxCoreFrame {
			return 31
		}
		chunk := buffer[:length]
		if _, err := io.ReadFull(pipe, chunk); err != nil || writeAll(os.Stdout, chunk) != nil {
			return 31
		}
	}
}

func isServicePipe(pipe net.Conn) bool {
	handle, ok := pipe.(descriptor)
	if !ok {
		return false
	}
	var pid uint32
	if windows.GetNamedPipeServerProcessId(windows.Handle(handle.Fd()), &pid) != nil {
		return false
	}
	status, err := queryServiceStatus()
	return err == nil && status.State == svc.Running && status.ProcessId == pid
}

func queryServiceStatus() (svc.Status, error) {
	const access = windows.SC_MANAGER_CONNECT
	manager, err := windows.OpenSCManager(nil, nil, access)
	if err != nil {
		return svc.Status{}, err
	}
	defer windows.CloseServiceHandle(manager)
	name, _ := windows.UTF16PtrFromString(serviceName)
	handleService, err := windows.OpenService(manager, name, windows.SERVICE_QUERY_STATUS)
	if err != nil {
		return svc.Status{}, err
	}
	service := mgr.Service{Handle: handleService}
	defer service.Close()
	return service.Query()
}

func serviceDiagnostic(status svc.Status, err error) string {
	if errors.Is(err, windows.ERROR_SERVICE_DOES_NOT_EXIST) {
		return "missing"
	}
	if err != nil {
		return "unknown"
	}
	switch status.State {
	case svc.Stopped:
		if status.Win32ExitCode == uint32(windows.ERROR_SERVICE_SPECIFIC_ERROR) {
			return fmt.Sprintf("stopped:W%d", status.ServiceSpecificExitCode)
		}
		return fmt.Sprintf("stopped:%d", status.Win32ExitCode)
	case svc.Running:
		return "running"
	case svc.StartPending:
		return "starting"
	case svc.StopPending:
		return "stopping"
	default:
		return "unknown"
	}
}

type owner struct {
	gui     windows.Handle
	pid     uint32
	session uint32
}

func clientOwner(pipe net.Conn, expectedGUI, expectedClient string) (owner, error) {
	handle, ok := pipe.(descriptor)
	var pid, session uint32
	if !ok || windows.GetNamedPipeClientProcessId(windows.Handle(handle.Fd()), &pid) != nil ||
		windows.ProcessIdToSessionId(pid, &session) != nil || session == 0 || !activeSession(session) {
		return owner{}, errors.New("client is outside the interactive console")
	}
	parent, err := parentProcess(pid)
	if err != nil {
		return owner{}, err
	}
	app, err := windows.OpenProcess(windows.SYNCHRONIZE|windows.PROCESS_QUERY_LIMITED_INFORMATION, false, parent)
	if err != nil {
		return owner{}, err
	}
	buffer := make([]uint16, 32768)
	size := uint32(len(buffer))
	var parentSession uint32
	if windows.QueryFullProcessImageName(app, 0, &buffer[0], &size) != nil ||
		!strings.EqualFold(windows.UTF16ToString(buffer[:size]), expectedGUI) ||
		windows.ProcessIdToSessionId(parent, &parentSession) != nil || parentSession != session || !sameUser(pid, app, expectedClient) {
		windows.CloseHandle(app)
		return owner{}, errors.New("client is not owned by the installed application")
	}
	return owner{gui: app, pid: parent, session: session}, nil
}

func activeSession(session uint32) bool {
	if windows.WTSGetActiveConsoleSessionId() == session {
		return true
	}
	var sessions *windows.WTS_SESSION_INFO
	var count uint32
	if windows.WTSEnumerateSessions(0, 0, 1, &sessions, &count) != nil {
		return false
	}
	defer windows.WTSFreeMemory(uintptr(unsafe.Pointer(sessions)))
	for _, item := range unsafe.Slice(sessions, count) {
		if item.SessionID == session && item.State == windows.WTSActive {
			return true
		}
	}
	return false
}

func userOf(process windows.Handle) (*windows.SID, error) {
	var token windows.Token
	if err := windows.OpenProcessToken(process, windows.TOKEN_QUERY, &token); err != nil {
		return nil, err
	}
	defer token.Close()
	user, err := token.GetTokenUser()
	if err != nil {
		return nil, err
	}
	return user.User.Sid, nil
}

func sameUser(processID uint32, app windows.Handle, expectedClient string) bool {
	client, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, processID)
	if err != nil {
		return false
	}
	defer windows.CloseHandle(client)
	buffer := make([]uint16, 32768)
	size := uint32(len(buffer))
	if windows.QueryFullProcessImageName(client, 0, &buffer[0], &size) != nil ||
		!strings.EqualFold(windows.UTF16ToString(buffer[:size]), expectedClient) {
		return false
	}
	clientUser, err := userOf(client)
	if err != nil {
		return false
	}
	appUser, err := userOf(app)
	return err == nil && clientUser.Equals(appUser)
}

func parentProcess(pid uint32) (uint32, error) {
	snapshot, err := windows.CreateToolhelp32Snapshot(windows.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return 0, err
	}
	defer windows.CloseHandle(snapshot)
	entry := windows.ProcessEntry32{}
	entry.Size = uint32(unsafe.Sizeof(entry))
	for err := windows.Process32First(snapshot, &entry); err == nil; err = windows.Process32Next(snapshot, &entry) {
		if entry.ProcessID == pid {
			return entry.ParentProcessID, nil
		}
	}
	return 0, errors.New("client no longer exists")
}

func (o owner) alive() bool {
	state, err := windows.WaitForSingleObject(o.gui, 0)
	return err == nil && state == uint32(windows.WAIT_TIMEOUT) && activeSession(o.session)
}

type broker struct {
	files      installation
	mu         sync.Mutex
	owner      owner
	core       bool
	cancelCore context.CancelFunc
	coreDone   chan struct{}
}

func (b *broker) Execute(_ []string, changes <-chan svc.ChangeRequest, status chan<- svc.Status) (bool, uint32) {
	status <- svc.Status{State: svc.StartPending, WaitHint: 25_000}
	pipe, err := winio.ListenPipe(pipeName, &winio.PipeConfig{SecurityDescriptor: pipeSecurity})
	if err != nil {
		return true, setupPipe
	}
	if err := b.cleanNetwork(); err != nil {
		pipe.Close()
		if errors.Is(err, errGuardCleanup) {
			return true, setupGuard
		}
		return true, setupDNS
	}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		defer close(done)
		b.serve(ctx, pipe)
	}()
	defer func() {
		status <- svc.Status{State: svc.StopPending, WaitHint: 20_000}
		cancel()
		pipe.Close()
		<-done
		b.mu.Lock()
		defer b.mu.Unlock()
		b.release()
	}()
	status <- svc.Status{State: svc.Running, Accepts: svc.AcceptStop | svc.AcceptShutdown}
	tick := time.NewTicker(time.Second)
	defer tick.Stop()
	for {
		select {
		case change := <-changes:
			switch change.Cmd {
			case svc.Stop, svc.Shutdown:
				return false, 0
			case svc.Interrogate:
				status <- change.CurrentStatus
			}
		case <-tick.C:
			b.mu.Lock()
			if b.owner.gui != 0 && !b.owner.alive() {
				b.release()
			}
			b.mu.Unlock()
		case <-done:
			return true, 1
		}
	}
}

func (b *broker) serve(ctx context.Context, listener net.Listener) {
	slots := make(chan struct{}, 12)
	for {
		pipe, err := listener.Accept()
		if err != nil {
			return
		}
		select {
		case slots <- struct{}{}:
			go func() {
				defer func() { <-slots }()
				defer pipe.Close()
				b.handle(ctx, pipe)
			}()
		default:
			pipe.Close()
		}
	}
}

func reply(pipe net.Conn, code uint32) error {
	var body [4]byte
	binary.LittleEndian.PutUint32(body[:], code)
	return writeAll(pipe, body[:])
}

func (b *broker) handle(ctx context.Context, pipe net.Conn) {
	if pipe.SetDeadline(time.Now().Add(5*time.Second)) != nil {
		return
	}
	// Read only the fixed-size header before checking the process. Otherwise
	// an early refusal can close the pipe while the client is still sending it.
	var header [5]byte
	if _, err := io.ReadFull(pipe, header[:]); err != nil {
		return
	}
	caller, err := clientOwner(pipe, b.files.gui, filepath.Join(filepath.Dir(b.files.helper), "levik-vpn-service.exe"))
	if err != nil {
		_ = reply(pipe, 5)
		return
	}
	defer windows.CloseHandle(caller.gui)
	op, size := command(header[0]), binary.LittleEndian.Uint32(header[1:])
	if op < checkService || op > stopCore || (op == startCore && (size == 0 || size > maxRequest)) ||
		(op != startCore && size != 0) {
		_ = reply(pipe, 87)
		return
	}
	payload := make([]byte, size)
	if _, err := io.ReadFull(pipe, payload); err != nil {
		return
	}
	defer clear(payload)
	if pipe.SetDeadline(time.Now().Add(17*time.Second)) != nil {
		return
	}
	if op == checkService {
		_ = reply(pipe, 0)
		return
	}
	if !caller.alive() || ctx.Err() != nil {
		return
	}
	if op == startCore {
		config, err := validatedXrayConfig(payload)
		if err != nil {
			_ = reply(pipe, 87)
			return
		}
		defer clear(config)
		b.runCore(ctx, pipe, caller, config)
		return
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	if ctx.Err() != nil || !caller.alive() || !b.claim(caller) {
		_ = reply(pipe, 170) // ERROR_BUSY
		return
	}
	var result guardResult
	switch op {
	case stopCore:
		if b.cancelCore != nil {
			b.cancelCore()
			<-b.coreDone
		}
	case guardStatus:
		result = b.runGuard("status")
	case guardEnable:
		result = b.runGuard("enable", b.files.gui, b.files.core, b.files.tuic, b.files.trustTunnel)
	case guardAllowTunnel:
		result = b.runGuard("allow-tunnel", "LevikVPN", "10.89.0.1")
	case guardDisable:
		result = b.runGuard("disable")
	case dnsEnable:
		if setDNSPolicy() != nil {
			result.code = 31
		}
	case dnsDisable:
		if restoreDNSPolicy() != nil {
			result.code = 31
		}
	}
	_ = writeAll(pipe, result.response())
}

func (b *broker) claim(caller owner) bool {
	if b.owner.gui != 0 {
		return b.owner.pid == caller.pid && b.owner.session == caller.session && b.owner.alive()
	}
	handle, err := windows.OpenProcess(windows.SYNCHRONIZE, false, caller.pid)
	if err != nil {
		return false
	}
	b.owner = owner{gui: handle, pid: caller.pid, session: caller.session}
	return true
}

func (b *broker) release() {
	if b.cancelCore != nil {
		b.cancelCore()
		if b.coreDone != nil {
			<-b.coreDone
		}
	}
	if b.cleanNetwork() == nil && b.owner.gui != 0 {
		windows.CloseHandle(b.owner.gui)
		b.owner = owner{}
	}
}

func (b *broker) cleanNetwork() error {
	return cleanupNetwork(b.guard, restoreDNSPolicy)
}

func (b *broker) guard(arguments ...string) uint32 {
	return b.runGuard(arguments...).code
}

func (b *broker) runGuard(arguments ...string) guardResult {
	ctx, cancel := context.WithTimeout(context.Background(), 12*time.Second)
	defer cancel()
	cmd := installedCommand(ctx, b.files.helper, arguments...)
	err := cmd.Run()
	return classifyGuardResult(err, ctx.Err(), cmd.Process != nil)
}

func installedCommand(ctx context.Context, executable string, arguments ...string) *exec.Cmd {
	cmd := exec.CommandContext(ctx, executable, arguments...)
	cmd.Dir = filepath.Dir(executable)
	cmd.Env = []string{
		"SystemRoot=" + os.Getenv("SystemRoot"),
		"WINDIR=" + os.Getenv("WINDIR"),
		"XRAY_LOCATION_ASSET=" + filepath.Dir(executable),
	}
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	return cmd
}

func (b *broker) runCore(ctx context.Context, pipe net.Conn, caller owner, config []byte) {
	b.mu.Lock()
	if ctx.Err() != nil || b.core || !caller.alive() || !b.claim(caller) {
		b.mu.Unlock()
		_ = reply(pipe, 170)
		return
	}
	ctx, cancel := context.WithCancel(ctx)
	b.core = true
	b.cancelCore = cancel
	lifetime := make(chan struct{})
	b.coreDone = lifetime
	b.mu.Unlock()
	defer func() {
		cancel()
		close(lifetime)
		b.mu.Lock()
		b.core = false
		b.cancelCore = nil
		b.coreDone = nil
		b.mu.Unlock()
	}()
	if pipe.SetDeadline(time.Time{}) != nil {
		return
	}
	go func() {
		var extra [1]byte
		_, _ = pipe.Read(extra[:])
		cancel()
	}()
	invokeCore(ctx, pipe, b.files.core, config)
}

func newCoreJob() (windows.Handle, error) {
	job, err := windows.CreateJobObject(nil, nil)
	if err != nil {
		return 0, err
	}
	var limits windows.JOBOBJECT_EXTENDED_LIMIT_INFORMATION
	limits.BasicLimitInformation.LimitFlags = windows.JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
	if _, err := windows.SetInformationJobObject(job, windows.JobObjectExtendedLimitInformation,
		uintptr(unsafe.Pointer(&limits)), uint32(unsafe.Sizeof(limits))); err != nil {
		windows.CloseHandle(job)
		return 0, err
	}
	return job, nil
}
