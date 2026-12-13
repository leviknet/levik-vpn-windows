//go:build windows

package main

import (
	"errors"
	"os"
	"time"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/svc"
	"golang.org/x/sys/windows/svc/mgr"
)

// Stable diagnostic codes for the installer. Never pass raw Windows errors
// (which may contain private paths) to the installer or support reports.
const (
	setupFiles    = 41
	setupAccess   = 42
	setupStop     = 43
	setupRegister = 44
	setupRecovery = 45
	setupStart    = 46
	setupWait     = 47
	setupPipe     = 48
	setupGuard    = 49
	setupDNS      = 50
)

func registerService(install bool) (int, error) {
	files, err := installedFiles()
	if err != nil {
		return setupFiles, err
	}
	manager, err := mgr.Connect()
	if err != nil {
		return setupAccess, err
	}
	defer manager.Disconnect()
	service, err := manager.OpenService(serviceName)
	if err == nil {
		defer service.Close()
		if err := stopRegisteredService(service); err != nil {
			return setupStop, err
		}
		if !install {
			if err := (&broker{files: files}).cleanNetwork(); err != nil {
				return setupStop, err
			}
			if err := service.Delete(); err != nil {
				return setupStop, err
			}
			return 0, nil
		}
	} else if !errors.Is(err, windows.ERROR_SERVICE_DOES_NOT_EXIST) {
		return setupAccess, err
	} else if !install {
		if err := (&broker{files: files}).cleanNetwork(); err != nil {
			return setupStop, err
		}
		return 0, nil
	}

	binary, err := os.Executable()
	if err != nil {
		return setupFiles, err
	}
	config := mgr.Config{
		ServiceType:    windows.SERVICE_WIN32_OWN_PROCESS,
		StartType:      mgr.StartAutomatic,
		ErrorControl:   mgr.ErrorNormal,
		BinaryPathName: `"` + binary + `"`,
		DisplayName:    "Levik VPN Network",
		Description:    "Manages the Levik VPN tunnel and Windows network protection.",
	}
	if service == nil {
		service, err = manager.CreateService(serviceName, binary, config)
		if err != nil {
			return setupRegister, err
		}
		defer service.Close()
	} else if err := service.UpdateConfig(config); err != nil {
		return setupRegister, err
	}
	if err := service.SetRecoveryActions([]mgr.RecoveryAction{
		{Type: mgr.ServiceRestart, Delay: 3 * time.Second},
		{Type: mgr.ServiceRestart, Delay: 10 * time.Second},
		{Type: mgr.NoAction},
	}, 3600); err != nil {
		return setupRecovery, err
	}
	if err := service.Start(); err != nil {
		return setupStart, err
	}
	return waitForState(service, svc.Running)
}

func stopRegisteredService(service *mgr.Service) error {
	status, err := service.Query()
	if err != nil || status.State == svc.Stopped {
		return err
	}
	if status.State != svc.StopPending {
		if _, err := service.Control(svc.Stop); err != nil && !errors.Is(err, windows.ERROR_SERVICE_NOT_ACTIVE) {
			return err
		}
	}
	_, err = waitForState(service, svc.Stopped)
	return err
}

func waitForState(service *mgr.Service, wanted svc.State) (int, error) {
	deadline := time.Now().Add(25 * time.Second)
	for time.Now().Before(deadline) {
		status, err := service.Query()
		if err != nil {
			return setupWait, err
		}
		if status.State == wanted {
			return 0, nil
		}
		if wanted == svc.Running && status.State == svc.Stopped {
			code := setupWait
			if status.Win32ExitCode == uint32(windows.ERROR_SERVICE_SPECIFIC_ERROR) {
				switch status.ServiceSpecificExitCode {
				case setupPipe, setupGuard, setupDNS:
					code = int(status.ServiceSpecificExitCode)
				}
			}
			return code, errors.New("Windows network service stopped during startup")
		}
		time.Sleep(200 * time.Millisecond)
	}
	return setupWait, errors.New("Windows network service did not change state")
}
