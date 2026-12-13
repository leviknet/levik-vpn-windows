package main

import (
	"errors"
	"time"
)

var errGuardCleanup = errors.New("cannot clear firewall protection")

// Service startup, shutdown and uninstall have no live tunnel to preserve.
// Retry only a transient general failure, never an access denial.
func cleanupNetwork(guard func(...string) uint32, restoreDNS func() error) error {
	code := guard("disable")
	if code == 31 {
		time.Sleep(250 * time.Millisecond)
		code = guard("disable")
	}
	dnsErr := restoreDNS()
	if code != 0 {
		return errors.Join(errGuardCleanup, dnsErr)
	}
	return dnsErr
}
