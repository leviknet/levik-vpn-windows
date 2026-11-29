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

func registerService(install bool) error {
	files, err := installedFiles()
	if err != nil {
		return err
	}
	manager, err := mgr.Connect()
	if err != nil {
		return err
	}
	defer manager.Disconnect()
	service, err := manager.OpenService(serviceName)
	if err == nil {
		defer service.Close()
		if err := stopRegisteredService(service); err != nil {
			return err
		}
		if !install {
			if err := (&broker{files: files}).cleanNetwork(); err != nil {
				return err
			}
			return service.Delete()
		}
	} else if !errors.Is(err, windows.ERROR_SERVICE_DOES_NOT_EXIST) {
		return err
	} else if !install {
		return (&broker{files: files}).cleanNetwork()
	}

	binary, err := os.Executable()
	if err != nil {
		return err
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
			return err
		}
		defer service.Close()
	} else if err := service.UpdateConfig(config); err != nil {
		return err
	}
	if err := service.SetRecoveryActions([]mgr.RecoveryAction{
		{Type: mgr.ServiceRestart, Delay: 3 * time.Second},
		{Type: mgr.ServiceRestart, Delay: 10 * time.Second},
		{Type: mgr.NoAction},
	}, 3600); err != nil {
		return err
	}
	if err := service.Start(); err != nil {
		return err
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
	return waitForState(service, svc.Stopped)
}

func waitForState(service *mgr.Service, wanted svc.State) error {
	deadline := time.Now().Add(25 * time.Second)
	for time.Now().Before(deadline) {
		status, err := service.Query()
		if err != nil || status.State == wanted {
			return err
		}
		if wanted == svc.Running && status.State == svc.Stopped {
			return errors.New("Windows network service stopped during startup")
		}
		time.Sleep(200 * time.Millisecond)
	}
	return errors.New("Windows network service did not change state")
}
