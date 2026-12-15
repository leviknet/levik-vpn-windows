//go:build windows

package main

import (
	"testing"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/svc"
)

func TestServiceDiagnostic(t *testing.T) {
	for _, test := range []struct {
		status svc.Status
		err    error
		want   string
	}{
		{svc.Status{}, windows.ERROR_SERVICE_DOES_NOT_EXIST, "missing"},
		{svc.Status{}, windows.ERROR_ACCESS_DENIED, "unknown"},
		{svc.Status{State: svc.StartPending}, nil, "starting"},
		{svc.Status{State: svc.StopPending}, nil, "stopping"},
		{svc.Status{State: svc.Running, ProcessId: 1234}, nil, "running"},
		{svc.Status{State: svc.Stopped, Win32ExitCode: 1067}, nil, "stopped:1067"},
		{svc.Status{State: svc.Stopped, Win32ExitCode: uint32(windows.ERROR_SERVICE_SPECIFIC_ERROR), ServiceSpecificExitCode: setupGuard}, nil, "stopped:W49"},
	} {
		if got := serviceDiagnostic(test.status, test.err); got != test.want {
			t.Errorf("got %q, want %q", got, test.want)
		}
	}
}
