package main

import (
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"os"
	"os/exec"
	"syscall"
	"testing"
)

func TestGuardFailureDetail(t *testing.T) {
	for _, test := range []struct {
		err     error
		ctxErr  error
		started bool
		want    string
	}{
		{&os.PathError{Op: "start", Path: "private", Err: syscall.Errno(2)}, nil, false, "launch:2"},
		{syscall.Errno(5), nil, false, "launch:5"},
		{syscall.Errno(5), nil, true, "wait:5"},
		{errors.New("private details"), nil, false, "launch:0"},
		{errors.New("killed"), context.DeadlineExceeded, true, "timeout"},
	} {
		data := classifyGuardResult(test.err, test.ctxErr, test.started).response()
		if binary.LittleEndian.Uint32(data) != 31 || len(data) != 9 || guardDiagnostic(bytes.NewReader(data[4:])) != test.want {
			t.Errorf("unexpected reply %v for %s", data, test.want)
		}
	}
}

func TestGuardHelperExit(t *testing.T) {
	if os.Getenv("LEVIK_TEST_GUARD_EXIT") == "31" {
		os.Exit(31)
	}
	cmd := exec.Command(os.Args[0], "-test.run=^TestGuardHelperExit$")
	cmd.Env = append(os.Environ(), "LEVIK_TEST_GUARD_EXIT=31")
	result := classifyGuardResult(cmd.Run(), nil, true)
	if result.code != 31 || guardDiagnostic(bytes.NewReader(result.response()[4:])) != "exit" {
		t.Fatal("an explicit helper exit must be distinguishable from a launch error")
	}
}

func TestGuardCompatibility(t *testing.T) {
	for _, code := range []uint32{0, 2, 3, 5, 1168} {
		data := guardResult{code: code, stage: guardExit}.response()
		if len(data) != 4 || binary.LittleEndian.Uint32(data) != code {
			t.Fatalf("changed existing status %d", code)
		}
	}
	for _, data := range [][]byte{nil, {guardLaunch, 2}, {255, 0, 0, 0, 0}} {
		if guardDiagnostic(bytes.NewReader(data)) != "unknown" {
			t.Fatal("invalid or legacy reply must not invent a cause")
		}
	}
}
