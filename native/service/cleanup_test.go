package main

import (
	"errors"
	"testing"
)

func TestNetworkCleanup(t *testing.T) {
	for _, test := range []struct {
		name             string
		results          []uint32
		dnsErr           error
		wantGuardFailure bool
	}{
		{"already clear", []uint32{0}, nil, false},
		{"transient error", []uint32{31, 0}, nil, false},
		{"persistent error", []uint32{31, 31}, nil, true},
		{"access denied", []uint32{5}, nil, true},
		{"DNS failure", []uint32{0}, errors.New("DNS"), false},
		{"both failures", []uint32{31, 5}, errors.New("DNS"), true},
	} {
		t.Run(test.name, func(t *testing.T) {
			calls, restores := 0, 0
			err := cleanupNetwork(func(args ...string) uint32 {
				if len(args) != 1 || args[0] != "disable" || calls >= len(test.results) {
					t.Fatalf("unexpected guard call %v", args)
				}
				calls++
				return test.results[calls-1]
			}, func() error { restores++; return test.dnsErr })
			if restores != 1 || calls != len(test.results) || errors.Is(err, errGuardCleanup) != test.wantGuardFailure ||
				(test.dnsErr != nil && !errors.Is(err, test.dnsErr)) || (err != nil) != (test.wantGuardFailure || test.dnsErr != nil) {
				t.Fatalf("guard calls %d, DNS calls %d, error %v", calls, restores, err)
			}
		})
	}
}
