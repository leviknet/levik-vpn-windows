//go:build windows

package main

import (
	"errors"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

const (
	dnsKey          = `SOFTWARE\Policies\Microsoft\Windows NT\DNSClient`
	dnsValue        = "DisableSmartNameResolution"
	backupKey       = `SOFTWARE\LevikVPN\NetworkService`
	backupValue     = "DNSPolicyBackup"
	missingDNSValue = uint64(1) << 32
)

func currentDNSPolicy() (uint64, error) {
	key, err := registry.OpenKey(registry.LOCAL_MACHINE, dnsKey, registry.QUERY_VALUE|registry.WOW64_64KEY)
	if errors.Is(err, registry.ErrNotExist) {
		return missingDNSValue, nil
	}
	if err != nil {
		return 0, err
	}
	defer key.Close()
	value, valueType, err := key.GetIntegerValue(dnsValue)
	if errors.Is(err, registry.ErrNotExist) {
		return missingDNSValue, nil
	}
	if err == nil && valueType != registry.DWORD {
		return 0, errors.New("unexpected Windows DNS policy type")
	}
	return value, err
}

func writeDNSPolicy(value uint64) error {
	key, _, err := registry.CreateKey(registry.LOCAL_MACHINE, dnsKey, registry.SET_VALUE|registry.WOW64_64KEY)
	if err != nil {
		return err
	}
	defer key.Close()
	if value == missingDNSValue {
		err := key.DeleteValue(dnsValue)
		if errors.Is(err, registry.ErrNotExist) {
			return nil
		}
		return err
	}
	if value > missingDNSValue {
		return windows.ERROR_INVALID_PARAMETER
	}
	return key.SetDWordValue(dnsValue, uint32(value))
}

func setDNSPolicy() error {
	key, _, err := registry.CreateKey(registry.LOCAL_MACHINE, backupKey, registry.QUERY_VALUE|registry.SET_VALUE|registry.WOW64_64KEY)
	if err != nil {
		return err
	}
	defer key.Close()
	saved, valueType, err := key.GetIntegerValue(backupValue)
	if errors.Is(err, registry.ErrNotExist) {
		previous, err := currentDNSPolicy()
		if err != nil {
			return err
		}
		if err := key.SetQWordValue(backupValue, previous); err != nil {
			return err
		}
	} else if err != nil {
		return err
	} else if valueType != registry.QWORD || saved > missingDNSValue {
		return errors.New("invalid DNS policy backup")
	}
	return writeDNSPolicy(1)
}

func restoreDNSPolicy() error {
	key, err := registry.OpenKey(registry.LOCAL_MACHINE, backupKey, registry.QUERY_VALUE|registry.SET_VALUE|registry.WOW64_64KEY)
	if errors.Is(err, registry.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	defer key.Close()
	previous, valueType, err := key.GetIntegerValue(backupValue)
	if errors.Is(err, registry.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	if valueType != registry.QWORD || previous > missingDNSValue {
		return errors.New("invalid DNS policy backup")
	}
	current, err := currentDNSPolicy()
	if err != nil {
		return err
	}
	// An administrator may have changed the policy while the VPN was active.
	if current == 1 {
		if err := writeDNSPolicy(previous); err != nil {
			return err
		}
	}
	return key.DeleteValue(backupValue)
}
