package main

import (
	"context"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"os/exec"
	"syscall"
)

// Keep the first four bytes compatible with existing clients. In particular,
// a missing executable (Windows error 2) must never look like "filters absent".
const (
	guardLaunch  byte = 1
	guardWait    byte = 2
	guardTimeout byte = 3
	guardExit    byte = 4
)

type guardResult struct {
	code   uint32
	stage  byte
	native uint32
}

func classifyGuardResult(err, contextErr error, started bool) guardResult {
	if err == nil {
		return guardResult{}
	}
	result := guardResult{code: 31, stage: guardLaunch}
	var failed *exec.ExitError
	if errors.As(err, &failed) && failed.ExitCode() > 0 {
		result.code = uint32(failed.ExitCode())
		result.stage = guardExit
	} else {
		if started {
			result.stage = guardWait
		}
		var errno syscall.Errno
		if errors.As(err, &errno) {
			result.native = uint32(errno)
		}
	}
	if errors.Is(contextErr, context.DeadlineExceeded) {
		result.stage = guardTimeout
	}
	return result
}

func (result guardResult) response() []byte {
	var data [9]byte
	binary.LittleEndian.PutUint32(data[:4], result.code)
	if result.stage == 0 || (result.code != 31 && result.code != 1) {
		return data[:4]
	}
	data[4] = result.stage
	binary.LittleEndian.PutUint32(data[5:], result.native)
	return data[:]
}

// Each pipe carries a single request. Older services close it after the code.
func guardDiagnostic(r io.Reader) string {
	var data [5]byte
	if _, err := io.ReadFull(r, data[:]); err != nil {
		return "unknown"
	}
	code := binary.LittleEndian.Uint32(data[1:])
	switch data[0] {
	case guardLaunch:
		return fmt.Sprintf("launch:%d", code)
	case guardWait:
		return fmt.Sprintf("wait:%d", code)
	case guardTimeout:
		return "timeout"
	case guardExit:
		return "exit"
	default:
		return "unknown"
	}
}
