//go:build windows

package main

import (
	"errors"
	"io/fs"
	"path/filepath"
	"unsafe"

	"golang.org/x/sys/windows"
)

// Covers both replacement of the elevated executable and its load-time DLLs,
// assets and configuration. The service refuses a user-writable installation.
func verifyProtectedTree(root string) error {
	if err := verifyProtectedPath(filepath.Dir(root)); err != nil {
		return err
	}
	return filepath.WalkDir(root, func(path string, _ fs.DirEntry, traversal error) error {
		if traversal != nil {
			return traversal
		}
		return verifyProtectedPath(path)
	})
}

func verifyProtectedPath(path string) error {
	name, err := windows.UTF16PtrFromString(path)
	if err != nil {
		return err
	}
	attributes, err := windows.GetFileAttributes(name)
	if err != nil || attributes&windows.FILE_ATTRIBUTE_REPARSE_POINT != 0 {
		return errors.New("unsafe file in Windows installation")
	}
	descriptor, err := windows.GetNamedSecurityInfo(path, windows.SE_FILE_OBJECT,
		windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION)
	if err != nil {
		return err
	}
	owner, _, err := descriptor.Owner()
	if err != nil || owner == nil || !trustedInstallSID(owner.String()) {
		return errors.New("untrusted Windows installation owner")
	}
	acl, _, err := descriptor.DACL()
	if err != nil || acl == nil {
		return errors.New("missing Windows installation access control")
	}
	// ACL.AceCount occupies the third two-byte slot in the fixed Win32 header.
	count := *(*uint16)(unsafe.Add(unsafe.Pointer(acl), 4))
	const writeAccess = windows.GENERIC_WRITE | windows.GENERIC_ALL | windows.WRITE_DAC | windows.WRITE_OWNER |
		windows.DELETE | windows.FILE_WRITE_DATA | windows.FILE_APPEND_DATA | windows.FILE_WRITE_EA |
		windows.FILE_WRITE_ATTRIBUTES | 0x40 // FILE_DELETE_CHILD
	for index := uint32(0); index < uint32(count); index++ {
		var ace *windows.ACCESS_ALLOWED_ACE
		if err := windows.GetAce(acl, index, &ace); err != nil {
			return err
		}
		if ace.Header.AceType == windows.ACCESS_DENIED_ACE_TYPE {
			continue
		}
		if ace.Header.AceType != windows.ACCESS_ALLOWED_ACE_TYPE {
			return errors.New("unsupported Windows installation access control")
		}
		if ace.Mask&writeAccess == 0 || ace.Header.AceFlags&windows.INHERIT_ONLY_ACE != 0 {
			continue
		}
		sid := (*windows.SID)(unsafe.Pointer(&ace.SidStart))
		if !trustedInstallSID(sid.String()) {
			return errors.New("Windows installation can be written by a standard user")
		}
	}
	return nil
}

func trustedInstallSID(sid string) bool {
	switch sid {
	case "S-1-5-18", "S-1-5-32-544", "S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464":
		return true // SYSTEM, Administrators, TrustedInstaller
	default:
		return false
	}
}
