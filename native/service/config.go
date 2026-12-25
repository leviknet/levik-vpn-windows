package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/netip"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"
)

const (
	maxXrayConfigBytes     = 2_000_000
	maxConfigGameProbes    = 256
	maxConfigServiceProbes = 32
)

var errXrayConfig = errors.New("unsupported Xray service configuration")

type configCheck func(any) bool
type configFields map[string]configCheck

// Use the verified document for the child process. Each JSON object is decoded
// exactly once and every option must be allowed at its specific location.
func validatedXrayConfig(input []byte) ([]byte, error) {
	if len(input) == 0 || len(input) > maxXrayConfigBytes || !utf8.Valid(input) {
		return nil, errXrayConfig
	}
	decoder := json.NewDecoder(bytes.NewReader(input))
	decoder.UseNumber()
	value, err := readConfigValue(decoder, 0)
	if err != nil {
		return nil, errXrayConfig
	}
	if _, err = decoder.Token(); err != io.EOF {
		return nil, errXrayConfig
	}
	if !configObject(configFields{
		"inbounds": validConfigInbounds, "outbounds": validConfigOutbounds,
	}, configFields{
		"log": validConfigLog, "api": validConfigAPI, "dns": validConfigDNS,
		"routing": validConfigRouting, "policy": validConfigPolicy, "stats": emptyConfigObject,
	})(value) {
		return nil, errXrayConfig
	}
	root := value.(map[string]any)
	if !validConfigAPIIngress(root) {
		return nil, errXrayConfig
	}
	return json.Marshal(root)
}

func readConfigValue(decoder *json.Decoder, depth int) (any, error) {
	if depth > 32 {
		return nil, errXrayConfig
	}
	token, err := decoder.Token()
	if err != nil {
		return nil, err
	}
	switch token {
	case json.Delim('{'):
		object := make(map[string]any)
		names := make(map[string]bool)
		for decoder.More() {
			next, err := decoder.Token()
			if err != nil {
				return nil, err
			}
			key, ok := next.(string)
			if !ok || !configKey(key) || len(object) >= 512 {
				return nil, errXrayConfig
			}
			folded := strings.ToLower(key)
			if names[folded] {
				return nil, errXrayConfig
			}
			names[folded] = true
			object[key], err = readConfigValue(decoder, depth+1)
			if err != nil {
				return nil, err
			}
		}
		end, err := decoder.Token()
		if err != nil || end != json.Delim('}') {
			return nil, errXrayConfig
		}
		return object, nil
	case json.Delim('['):
		array := []any{}
		for decoder.More() {
			if len(array) >= 50_000 {
				return nil, errXrayConfig
			}
			item, err := readConfigValue(decoder, depth+1)
			if err != nil {
				return nil, err
			}
			array = append(array, item)
		}
		end, err := decoder.Token()
		if err != nil || end != json.Delim(']') {
			return nil, errXrayConfig
		}
		return array, nil
	case json.Delim('}'), json.Delim(']'):
		return nil, errXrayConfig
	case nil:
		return nil, errXrayConfig
	default:
		if text, ok := token.(string); ok && !configText(text, 0, 4096) {
			return nil, errXrayConfig
		}
		return token, nil
	}
}

func configKey(key string) bool {
	if len(key) == 0 || len(key) > 253 {
		return false
	}
	for _, char := range key {
		if char < 33 || char > 126 {
			return false
		}
	}
	return true
}

func configObject(required, optional configFields) configCheck {
	return func(value any) bool {
		object, ok := value.(map[string]any)
		if !ok {
			return false
		}
		for key, check := range required {
			if field, present := object[key]; !present || !check(field) {
				return false
			}
		}
		for key, field := range object {
			if _, checked := required[key]; checked {
				continue
			}
			if check := optional[key]; check == nil || !check(field) {
				return false
			}
		}
		return true
	}
}

func configArray(minimum, maximum int, check configCheck) configCheck {
	return func(value any) bool {
		array, ok := value.([]any)
		if !ok || len(array) < minimum || len(array) > maximum {
			return false
		}
		for _, item := range array {
			if !check(item) {
				return false
			}
		}
		return true
	}
}

func configEnum(values ...string) configCheck {
	return func(value any) bool {
		text, ok := value.(string)
		if !ok {
			return false
		}
		for _, candidate := range values {
			if text == candidate {
				return true
			}
		}
		return false
	}
}

func configBool(value any) bool { _, ok := value.(bool); return ok }

func configFalse(value any) bool { flag, ok := value.(bool); return ok && !flag }

func configInt(value any) (int, bool) {
	number, ok := value.(json.Number)
	if !ok {
		return 0, false
	}
	n, err := strconv.Atoi(string(number))
	return n, err == nil
}

func configInteger(minimum, maximum int) configCheck {
	return func(value any) bool {
		n, ok := configInt(value)
		return ok && n >= minimum && n <= maximum
	}
}

func configText(value any, minimum, maximum int) bool {
	text, ok := value.(string)
	return ok && len(text) >= minimum && len(text) <= maximum &&
		!strings.ContainsRune(text, utf8.RuneError) && strings.IndexFunc(text, unicode.IsControl) == -1
}

func configString(minimum, maximum int) configCheck {
	return func(value any) bool { return configText(value, minimum, maximum) }
}

func configPattern(pattern string) configCheck {
	compiled := regexp.MustCompile(pattern)
	return func(value any) bool { text, ok := value.(string); return ok && compiled.MatchString(text) }
}

func configBoundedPattern(pattern string, maximum int) configCheck {
	match := configPattern(pattern)
	return func(value any) bool { return configText(value, 1, maximum) && match(value) }
}

func configExactStrings(options ...[]string) configCheck {
	return func(value any) bool {
		array, ok := value.([]any)
		if !ok {
			return false
		}
		for _, strings := range options {
			if len(strings) != len(array) {
				continue
			}
			matches := true
			for index, text := range strings {
				if array[index] != text {
					matches = false
					break
				}
			}
			if matches {
				return true
			}
		}
		return false
	}
}

var (
	emptyConfigObject = configObject(nil, nil)
	configTag         = configPattern("^[a-zA-Z0-9_-]{1,128}$")
	configPort        = configInteger(1, 65535)
	configPassword    = configPattern("^[a-f0-9]{48}$")
	configDomainLabel = regexp.MustCompile("^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$")
	configBuiltinGeo  = configPattern("^[a-zA-Z0-9_-]{1,96}(?:@[a-zA-Z0-9_-]{1,32})?$")
	configUUID        = configPattern("(?i)^[a-f0-9-]{32,36}$")
	configHeader      = configPattern("^[a-zA-Z0-9!#$%&'*+.^_|~-]{1,128}$")
	configStrategy    = configEnum("AsIs", "UseIP", "UseIPv4", "UseIPv6", "UseIPv4v6", "UseIPv6v4",
		"ForceIP", "ForceIPv4", "ForceIPv6", "ForceIPv4v6", "ForceIPv6v4")
)

func configIP(value any) bool {
	text, ok := value.(string)
	if !ok {
		return false
	}
	ip, err := netip.ParseAddr(text)
	return err == nil && ip.Zone() == ""
}

func configHostname(value any) bool {
	text, ok := value.(string)
	if !ok || len(text) == 0 || len(text) > 253 {
		return false
	}
	for _, label := range strings.Split(strings.TrimSuffix(text, "."), ".") {
		if !configDomainLabel.MatchString(label) {
			return false
		}
	}
	return true
}

func configHost(value any) bool {
	text, ok := value.(string)
	if !ok {
		return false
	}
	if strings.HasPrefix(text, "[") && strings.HasSuffix(text, "]") {
		return configIP(text[1:len(text)-1]) && strings.Contains(text, ":")
	}
	return configIP(text) || configHostname(text)
}

func configHostHeader(value any) bool {
	if configHost(value) {
		return true
	}
	text, ok := value.(string)
	if !ok || len(text) > 256 {
		return false
	}
	host, port, err := net.SplitHostPort(text)
	return err == nil && configHost(host) && configPort(json.Number(port))
}

func configDomain(value any) bool {
	text, ok := value.(string)
	if !ok {
		return false
	}
	switch head, tail, found := strings.Cut(text, ":"); {
	case !found:
		return configHostname(text)
	case head == "full", head == "domain":
		return configHostname(tail)
	case head == "geosite":
		return configBuiltinGeo(tail)
	case head == "regexp":
		if len(tail) > 512 || !strings.HasPrefix(tail, "^") || !strings.HasSuffix(tail, "$") {
			return false
		}
		_, err := regexp.Compile(tail)
		return err == nil
	default:
		return false
	}
}

func configIPRule(value any) bool {
	text, ok := value.(string)
	if !ok {
		return false
	}
	if country, found := strings.CutPrefix(text, "geoip:"); found {
		return configBuiltinGeo(country)
	}
	if configIP(text) {
		return true
	}
	_, err := netip.ParsePrefix(text)
	return err == nil
}

func configInterface(value any) bool {
	text, ok := value.(string)
	return ok && configText(text, 1, 256) && strings.TrimSpace(text) == text &&
		!strings.ContainsAny(text, "<>:\"/\\|?*") && !strings.EqualFold(text, "auto") &&
		!strings.EqualFold(text, "LevikVPN")
}

func configProcess(value any) bool {
	text, ok := value.(string)
	return ok && configText(text, 5, 255) && strings.HasSuffix(strings.ToLower(text), ".exe") &&
		!strings.ContainsAny(text, "<>:\"/\\|?*")
}

func configRange(value any, minimum, maximum int) bool {
	if n, ok := configInt(value); ok {
		return n >= minimum && n <= maximum
	}
	text, ok := value.(string)
	if !ok || len(text) == 0 || len(text) > 32 {
		return false
	}
	first, last, rangeFound := strings.Cut(text, "-")
	start, err := strconv.Atoi(first)
	if err != nil || start < minimum || start > maximum {
		return false
	}
	if !rangeFound {
		return true
	}
	end, err := strconv.Atoi(last)
	return err == nil && end >= start && end <= maximum
}

func configBoundedRange(minimum, maximum int) configCheck {
	return func(value any) bool { return configRange(value, minimum, maximum) }
}

func configPortList(value any) bool {
	if configPort(value) {
		return true
	}
	text, ok := value.(string)
	if !ok || len(text) == 0 || len(text) > 512 {
		return false
	}
	for _, part := range strings.Split(text, ",") {
		if !configRange(part, 1, 65535) {
			return false
		}
	}
	return true
}

var validConfigLog = configObject(configFields{"loglevel": configEnum("none", "error", "warning", "info")},
	configFields{"access": configEnum("none")})

var validConfigAPI = configObject(configFields{
	"tag":      configEnum("levik-api"),
	"services": configArray(1, 2, configEnum("StatsService", "RoutingService")),
}, configFields{
	"listen": configEnum("127.0.0.1:47185"),
})

const configAPIInbound = "levik-service-api-in"

// Stats-only legacy gRPC may bind the fixed loopback address. Mutable routing
// uses the distinguished authenticated proxy ingress and no raw API listener.
func validConfigAPIIngress(root map[string]any) bool {
	api, hasAPI := root["api"].(map[string]any)
	inbounds := root["inbounds"].([]any)
	hasProxy := false
	for _, item := range inbounds {
		if item.(map[string]any)["tag"] == configAPIInbound {
			hasProxy = true
		}
	}
	matchedRule := false
	routing, _ := root["routing"].(map[string]any)
	rules, _ := routing["rules"].([]any)
	for _, item := range rules {
		rule := item.(map[string]any)
		if rule["outboundTag"] != "levik-api" {
			continue
		}
		if len(rule) != 3 || !configExactStrings([]string{configAPIInbound})(rule["inboundTag"]) || matchedRule {
			return false
		}
		matchedRule = true
	}
	if !hasAPI {
		return !hasProxy && !matchedRule
	}
	services := api["services"].([]any)
	if len(services) == 2 && services[0] == services[1] {
		return false
	}
	if _, hasRaw := api["listen"]; hasRaw {
		return !hasProxy && !matchedRule && configExactStrings([]string{"StatsService"})(api["services"])
	}
	return hasProxy && matchedRule
}

func validConfigInbounds(value any) bool {
	inbounds, ok := value.([]any)
	if !ok || len(inbounds) < 1 || len(inbounds) > 5+maxConfigGameProbes+maxConfigServiceProbes || !validConfigTUN(inbounds[0]) {
		return false
	}
	seenTags := map[string]bool{"levik-tun-in": true}
	seenPorts := map[int]bool{47185: true}
	for _, inbound := range inbounds[1:] {
		object, ok := inbound.(map[string]any)
		if !ok || !validConfigProbe(object) {
			return false
		}
		tag := object["tag"].(string)
		port, _ := configInt(object["port"])
		if seenTags[tag] || seenPorts[port] {
			return false
		}
		seenTags[tag], seenPorts[port] = true, true
	}
	return true
}

var configTUNShape = configObject(configFields{
	"tag": configEnum("levik-tun-in"), "protocol": configEnum("tun"),
	"settings": configObject(configFields{
		"name": configEnum("LevikVPN"), "desc": configEnum("Levik VPN"),
		"mtu": configInteger(1500, 1500), "dns": configArray(1, 1, configIP),
		"gateway": configExactStrings([]string{"10.89.0.1/30"}, []string{"10.89.0.1/30", "fdfe:89::1/126"}),
		"autoSystemRoutingTable": configExactStrings(
			[]string{"0.0.0.0/1", "128.0.0.0/1"},
			[]string{"0.0.0.0/1", "128.0.0.0/1", "::/1", "8000::/1"}),
		"autoOutboundsInterface": configInterface,
	}, nil),
	"sniffing": configObject(configFields{
		"enabled":      func(v any) bool { return v == true },
		"routeOnly":    func(v any) bool { return v == true },
		"destOverride": configExactStrings([]string{"http", "tls", "quic"}),
	}, nil),
}, nil)

func validConfigTUN(value any) bool {
	if !configTUNShape(value) {
		return false
	}
	settings := value.(map[string]any)["settings"].(map[string]any)
	return len(settings["gateway"].([]any))*2 == len(settings["autoSystemRoutingTable"].([]any))
}

var configProbeShape = configObject(configFields{
	"tag": configTag, "protocol": configEnum("http", "socks"),
	"listen": configEnum("127.0.0.1"), "port": configPort,
	"settings": func(v any) bool { _, ok := v.(map[string]any); return ok },
}, nil)

func configProbeAccounts(user string) configCheck {
	return configArray(1, 1, configObject(configFields{"user": configEnum(user), "pass": configPassword}, nil))
}

var (
	serviceProbeTag = regexp.MustCompile("^levik-service-endpoint-([0-9]{2})-probe$")
	gameProbeTag    = regexp.MustCompile("^levik-game-probe-(0|[1-9][0-9]{0,2})$")
	serviceProbe    = configObject(configFields{
		"allowTransparent": configFalse, "accounts": configProbeAccounts("levik-service"),
	}, nil)
	gameProbe = configObject(configFields{
		"auth": configEnum("password"), "accounts": configProbeAccounts("levik-game"),
		"udp": func(v any) bool { return v == true }, "ip": configEnum("127.0.0.1"),
	}, nil)
)

func configProbeIndex(tag string, pattern *regexp.Regexp, maximum int) (int, bool) {
	parts := pattern.FindStringSubmatch(tag)
	if len(parts) != 2 {
		return 0, false
	}
	index, err := strconv.Atoi(parts[1])
	return index, err == nil && index <= maximum
}

func validConfigProbe(inbound map[string]any) bool {
	if !configProbeShape(inbound) {
		return false
	}
	tag, protocol := inbound["tag"].(string), inbound["protocol"].(string)
	port, _ := configInt(inbound["port"])
	if protocol == "http" {
		switch tag {
		case "levik-health":
			return port == 47186 && serviceProbe(inbound["settings"])
		case configAPIInbound:
			return port == 47187 && serviceProbe(inbound["settings"])
		default:
			index, ok := configProbeIndex(tag, serviceProbeTag, maxConfigServiceProbes-1)
			return ok && port == 47200+index && serviceProbe(inbound["settings"])
		}
	}
	switch tag {
	case "levik-game-direct":
		return port == 47279 && gameProbe(inbound["settings"])
	case "levik-game-data-check":
		return port == 47280 && gameProbe(inbound["settings"])
	default:
		index, ok := configProbeIndex(tag, gameProbeTag, maxConfigGameProbes-1)
		return ok && port == 48000+index && gameProbe(inbound["settings"])
	}
}

func configResolver(value any) bool {
	if configIP(value) {
		return true
	}
	text, ok := value.(string)
	if !ok || len(text) > 512 || strings.ContainsAny(text, "\\%") {
		return false
	}
	endpoint, err := url.Parse(text)
	if err != nil || endpoint.Host == "" || !configHost(endpoint.Hostname()) ||
		endpoint.User != nil || endpoint.Fragment != "" || endpoint.RawQuery != "" || endpoint.ForceQuery {
		return false
	}
	switch endpoint.Scheme {
	case "https+local":
		if endpoint.Hostname() != "1.1.1.1" && endpoint.Hostname() != "8.8.8.8" {
			return false
		}
		fallthrough
	case "https":
		return endpoint.Path == "/dns-query" && (endpoint.Port() == "" || endpoint.Port() == "443")
	case "tcp":
		return (endpoint.Path == "" || endpoint.Path == "/") && configIP(endpoint.Hostname()) &&
			(endpoint.Port() == "" || endpoint.Port() == "53")
	default:
		return false
	}
}

func configDNSHosts(value any) bool {
	hosts, ok := value.(map[string]any)
	if !ok || len(hosts) > 64 {
		return false
	}
	for host, addresses := range hosts {
		if !configDomain(host) || !(configIP(addresses) || configArray(1, 8, configIP)(addresses)) {
			return false
		}
	}
	return true
}

var configDNSObject = configObject(configFields{"address": configResolver}, configFields{
	"domains": configArray(1, 1000, configDomain), "skipFallback": configBool,
	"finalQuery": configBool, "tag": configPattern("^(levik-dns|levik-service-rule-[0-9]{1,3}-dns)$"),
})

var validConfigDNS = configObject(configFields{
	"tag": configEnum("levik-dns"), "servers": configArray(1, 1024, func(value any) bool {
		return configResolver(value) || configDNSObject(value)
	}),
}, configFields{
	"hosts": configDNSHosts, "disableFallbackIfMatch": configBool,
	"queryStrategy": configEnum("UseIP", "UseIPv4", "UseIPv6"),
})

var configRouteRule = configObject(configFields{"type": configEnum("field")}, configFields{
	"inboundTag": configArray(1, 128, configTag), "ip": configArray(1, 50_000, configIPRule),
	"domain": configArray(1, 1000, configDomain), "process": configArray(1, 256, configProcess),
	"network": configEnum("tcp", "udp", "tcp,udp", "udp,tcp"), "port": configPortList,
	"outboundTag": configTag, "balancerTag": configTag, "ruleTag": configTag,
})

func validConfigRouteRule(value any) bool {
	if !configRouteRule(value) {
		return false
	}
	rule := value.(map[string]any)
	_, outbound := rule["outboundTag"]
	_, balanced := rule["balancerTag"]
	return outbound != balanced
}

func configBalancerSelector(value any) bool {
	return configTag(value) && !strings.HasPrefix("levik-api", value.(string))
}

var validConfigRouting = configObject(configFields{
	"rules": configArray(1, 2048, validConfigRouteRule),
}, configFields{
	"domainStrategy": configEnum("AsIs", "IPIfNonMatch", "IPOnDemand"),
	"domainMatcher":  configEnum("hybrid", "linear"),
	"balancers": configArray(1, 1024, configObject(configFields{
		"tag": configTag, "selector": configArray(1, 64, configBalancerSelector),
		"strategy": configObject(configFields{"type": configEnum("random")}, nil),
	}, nil)),
})

var validConfigPolicy = configObject(configFields{
	"system": configObject(nil, configFields{
		"statsInboundDownlink": configBool, "statsInboundUplink": configBool,
		"statsOutboundDownlink": configBool, "statsOutboundUplink": configBool,
	}),
}, nil)

func validConfigOutbounds(value any) bool {
	array, ok := value.([]any)
	if !ok || len(array) == 0 || len(array) > 320 {
		return false
	}
	tags := make(map[string]bool)
	for _, item := range array {
		if !validConfigOutbound(item) {
			return false
		}
		current := item.(map[string]any)
		tag := current["tag"].(string)
		stream, _ := current["streamSettings"].(map[string]any)
		socket, _ := stream["sockopt"].(map[string]any)
		if dialer, ok := socket["dialerProxy"].(string); ok && dialer != "levik-fragment" {
			// Only the dedicated XHTTP exit may dial through the selected TLS entry.
			first := array[0].(map[string]any)
			outer, _ := first["streamSettings"].(map[string]any)
			if tag != "levik-lte-personal" || current["protocol"] != "vless" || stream["network"] != "xhttp" ||
				stream["security"] != "reality" || !tags[dialer] || dialer != first["tag"] ||
				first["protocol"] != "vless" || outer["network"] != "xhttp" || outer["security"] != "tls" ||
				configLocalVLESS(first["settings"]) || configLocalVLESS(current["settings"]) {
				return false
			}
		}
		if tags[tag] || tag == "levik-api" {
			return false
		}
		tags[tag] = true
	}
	return true
}

var configOutboundShape = configObject(configFields{
	"tag": configTag, "protocol": configEnum("vless", "vmess", "trojan", "shadowsocks", "hysteria", "hysteria2",
		"socks", "http", "freedom", "blackhole", "dns", "loopback"),
}, configFields{
	"settings":       func(v any) bool { _, ok := v.(map[string]any); return ok },
	"streamSettings": validConfigStream,
	"mux": configObject(nil, configFields{
		"enabled": configBool, "concurrency": configInteger(-1, 256),
		"xudpConcurrency": configInteger(-1, 256), "xudpProxyUDP443": configEnum("reject", "allow", "skip"),
	}),
})

func validConfigOutbound(value any) bool {
	if !configOutboundShape(value) {
		return false
	}
	object := value.(map[string]any)
	protocol := object["protocol"].(string)
	settings := object["settings"]
	if protocol == "vless" && !validConfigVLESSLoopback(settings) {
		return false
	}
	stream, _ := object["streamSettings"].(map[string]any)
	if (protocol == "blackhole" || protocol == "dns" || protocol == "loopback") && (stream != nil || object["mux"] != nil) {
		return false
	}
	if sockopt, ok := stream["sockopt"].(map[string]any); ok {
		if _, bound := sockopt["interface"]; bound && !((protocol == "freedom" && object["tag"] == "direct") ||
			(protocol == "vless" && configLocalVLESS(settings))) {
			return false
		}
	}
	switch protocol {
	case "blackhole", "dns":
		return settings == nil || emptyConfigObject(settings)
	case "loopback":
		return configObject(configFields{
			"inboundTag": configEnum("levik-service-main-in", "levik-service-default-in"),
		}, nil)(settings)
	default:
		return configOutboundSettings[protocol](settings)
	}
}

func configLocalVLESS(settings any) bool {
	obj, ok := settings.(map[string]any)
	if !ok {
		return false
	}
	endpoints, ok := obj["vnext"].([]any)
	if !ok || len(endpoints) != 1 {
		return false
	}
	endpoint, ok := endpoints[0].(map[string]any)
	if !ok || endpoint["address"] != "127.0.0.1" {
		return false
	}
	port, ok := configInt(endpoint["port"])
	return ok && port >= 1024 && port <= 65535
}

// TUIC and TrustTunnel replace the port-1 sentinel with a single ephemeral
// VLESS endpoint before the configuration crosses into the service.
func validConfigVLESSLoopback(settings any) bool {
	object, ok := settings.(map[string]any)
	if !ok {
		return false
	}
	endpoints, ok := object["vnext"].([]any)
	if !ok {
		return false
	}
	for _, item := range endpoints {
		endpoint, ok := item.(map[string]any)
		if !ok {
			return false
		}
		address, ok := endpoint["address"].(string)
		if !ok {
			return false
		}
		ip, _ := netip.ParseAddr(strings.Trim(address, "[]"))
		if ip.IsLoopback() || strings.EqualFold(strings.TrimSuffix(address, "."), "localhost") {
			if !configLocalVLESS(settings) {
				return false
			}
			return configExactLoopbackUser(endpoint["users"])
		}
	}
	return true
}

var configLoopbackUUID = configPattern("(?i)^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$")

var configExactLoopbackUser = configArray(1, 1, configObject(configFields{
	"id": func(value any) bool {
		return value != "00000000-0000-4000-8000-000000000000" && configLoopbackUUID(value)
	},
	"encryption": configEnum("none"),
}, nil))

var configEndpointFields = configFields{"address": configHost, "port": configPort}

func configEndpointList(name string, attributes configFields, optional configFields) configCheck {
	fields := configFields{"address": configHost, "port": configPort}
	for key, check := range attributes {
		fields[key] = check
	}
	return configObject(configFields{name: configArray(1, 8, configObject(fields, optional))}, nil)
}

var (
	configProxyAccount = configObject(configFields{"user": configString(1, 256), "pass": configString(1, 1024)},
		configFields{"level": configInteger(0, 255)})
	configUserMeta  = configFields{"level": configInteger(0, 255), "email": configString(0, 256)}
	configVLESSUser = configObject(configFields{"id": configUUID}, configFields{
		"encryption": configBoundedPattern("^[A-Za-z0-9._-]+$", 2048), "flow": configEnum("", "xtls-rprx-vision", "xtls-rprx-vision-udp443"),
		"level": configInteger(0, 255), "email": configString(0, 256),
	})
	configVMessUser = configObject(configFields{"id": configUUID}, configFields{
		"alterId": configInteger(0, 65535), "security": configEnum("auto", "aes-128-gcm", "chacha20-poly1305", "none", "zero"),
		"level": configInteger(0, 255), "email": configString(0, 256),
	})
	configOutboundSettings = map[string]configCheck{
		"vless":  configEndpointList("vnext", configFields{"users": configArray(1, 8, configVLESSUser)}, nil),
		"vmess":  configEndpointList("vnext", configFields{"users": configArray(1, 8, configVMessUser)}, nil),
		"trojan": configEndpointList("servers", configFields{"password": configString(1, 1024)}, configUserMeta),
		"shadowsocks": configEndpointList("servers", configFields{
			"method": configEnum("aes-128-gcm", "aes-256-gcm", "chacha20-poly1305", "chacha20-ietf-poly1305", "xchacha20-poly1305",
				"xchacha20-ietf-poly1305", "2022-blake3-aes-128-gcm", "2022-blake3-aes-256-gcm", "2022-blake3-chacha20-poly1305"),
			"password": configString(1, 2048),
		}, configUserMeta),
		"hysteria":  validConfigHysteria,
		"hysteria2": validConfigHysteria,
		"socks":     configEndpointList("servers", nil, configFields{"users": configArray(1, 8, configProxyAccount)}),
		"http":      configEndpointList("servers", nil, configFields{"users": configArray(1, 8, configProxyAccount)}),
		"freedom": configObject(nil, configFields{
			"domainStrategy": configStrategy,
			"fragment": configObject(configFields{
				"packets": func(v any) bool { return v == "tlshello" || configRange(v, 1, 1024) },
				"length":  configBoundedRange(1, 65535), "interval": configBoundedRange(0, 60000),
			}, nil),
		}),
	}
)

var validConfigHysteria = configObject(configFields{
	"version": configInteger(2, 2), "address": configHost, "port": configPort,
}, nil)

func configHTTPPath(value any) bool {
	text, ok := value.(string)
	return ok && configText(text, 1, 2048) && strings.HasPrefix(text, "/") &&
		!strings.HasPrefix(text, "//") && !strings.ContainsRune(text, '\\')
}

func configHeaders(value any) bool {
	headers, ok := value.(map[string]any)
	if !ok || len(headers) > 32 {
		return false
	}
	for key, header := range headers {
		if !configHeader(key) || !(configText(header, 0, 2048) ||
			configArray(1, 16, configString(0, 2048))(header)) {
			return false
		}
	}
	return true
}

var (
	configTLS = configObject(nil, configFields{
		"serverName": configHost, "fingerprint": configString(0, 64), "allowInsecure": configBool,
		"alpn":              configArray(1, 8, configString(1, 32)),
		"minVersion":        configEnum("1.0", "1.1", "1.2", "1.3"),
		"maxVersion":        configEnum("1.0", "1.1", "1.2", "1.3"),
		"disableSystemRoot": configBool, "enableSessionResumption": configBool,
	})
	configReality = configObject(nil, configFields{
		"serverName": configHost, "fingerprint": configString(0, 64),
		"publicKey": configPattern("^[A-Za-z0-9_-]{0,128}$"), "password": configPattern("^[A-Za-z0-9_-]{0,128}$"),
		"shortId": configPattern("^[a-fA-F0-9]{0,16}$"), "spiderX": configHTTPPath,
		"mldsa65Verify": configBoundedPattern("^[A-Za-z0-9_-]+$", 4096), "show": configFalse,
	})
	configWebSocket = configObject(nil, configFields{
		"path": configHTTPPath, "headers": configHeaders, "host": configHostHeader,
		"acceptProxyProtocol": configFalse,
		"heartbeatPeriod":     configInteger(0, 300),
	})
	configGRPC = configObject(nil, configFields{
		"serviceName": configString(0, 512), "authority": configHostHeader, "multiMode": configBool,
		"idle_timeout": configInteger(0, 3600), "health_check_timeout": configInteger(0, 3600),
		"permit_without_stream": configBool, "initial_windows_size": configInteger(0, 16_777_216),
	})
	configHTTPMethod = configEnum("GET", "POST", "PUT", "PATCH", "HEAD", "OPTIONS")
	configTCP        = configObject(nil, configFields{
		"acceptProxyProtocol": configFalse,
		"header": configObject(configFields{"type": configEnum("none", "http")}, configFields{
			"request": configObject(nil, configFields{
				"version": configEnum("1.0", "1.1"), "method": configHTTPMethod,
				"path": configArray(1, 16, configHTTPPath), "headers": configHeaders,
			}),
		}),
	})
	configHysteriaTransport = configObject(configFields{"version": configInteger(2, 2), "auth": configString(1, 512)},
		configFields{"udpIdleTimeout": configInteger(1, 3600)})
	configFinalMask = configObject(configFields{
		"udp": configArray(1, 1, configObject(configFields{
			"type":     configEnum("salamander"),
			"settings": configObject(configFields{"password": configString(4, 1024)}, nil),
		}, nil)),
	}, nil)
	configSockopt = configObject(nil, configFields{
		"interface": configInterface, "domainStrategy": configStrategy, "dialerProxy": configPattern("^levik-(fragment|server-[0-9]{1,3}-[a-f0-9]{10})$"),
	})
	configXHTTPMux = configObject(nil, configFields{
		"maxConcurrency": configBoundedRange(0, 256), "maxConnections": configBoundedRange(0, 256),
		"cMaxReuseTimes": configBoundedRange(0, 100_000), "hMaxRequestTimes": configBoundedRange(0, 100_000),
		"hMaxReusableSecs": configBoundedRange(0, 86_400), "hKeepAlivePeriod": configBoundedRange(0, 86_400),
	})
)

func configXHTTPOptions(allowDownload bool) configFields {
	v := configFields{
		"xPaddingBytes": configBoundedRange(0, 65535), "xPaddingObfsMode": configBool,
		"xPaddingKey": configHeader, "xPaddingHeader": configHeader, "xPaddingMethod": configEnum("tokenish", "repeat-x"),
		"xPaddingPlacement": configEnum("query", "header", "cookie", "queryInHeader"),
		"sessionIDKey":      configHeader, "sessionKey": configHeader, "seqKey": configHeader, "uplinkDataKey": configHeader,
		"sessionIDLength": configBoundedRange(1, 128), "sessionIDTable": configString(1, 128),
		"scMaxEachPostBytes": configBoundedRange(1, 4_194_304), "scMinPostsIntervalMs": configBoundedRange(0, 60_000),
		"scMaxBufferedPosts": configBoundedRange(0, 256), "scStreamUpServerSecs": configBoundedRange(0, 3600),
		"serverMaxHeaderBytes": configBoundedRange(1024, 1_048_576), "uplinkChunkSize": configBoundedRange(1, 65535),
		"noGRPCHeader": configBool, "noSSEHeader": configBool,
		"uplinkHTTPMethod": configHTTPMethod, "xmux": configXHTTPMux,
	}
	placement := configEnum("path", "query", "header", "cookie", "body")
	for _, name := range []string{"sessionIDPlacement", "sessionPlacement", "seqPlacement", "uplinkDataPlacement"} {
		v[name] = placement
	}
	if allowDownload {
		v["downloadSettings"] = validConfigDownloadStream
	}
	return v
}

func configXHTTP(value any, allowDownload bool) bool {
	fields := configXHTTPOptions(allowDownload)
	fields["host"], fields["path"] = configHostHeader, configHTTPPath
	fields["mode"] = configEnum("auto", "packet-up", "stream-up", "stream-one")
	fields["headers"] = configHeaders
	fields["extra"] = configObject(nil, configXHTTPOptions(allowDownload))
	return configObject(nil, fields)(value)
}

func configStreamOptions(allowDownload bool) configFields {
	xhttp := func(v any) bool { return configXHTTP(v, allowDownload) }
	return configFields{
		"network":     configEnum("tcp", "raw", "ws", "grpc", "httpupgrade", "xhttp", "splithttp", "hysteria"),
		"security":    configEnum("none", "tls", "reality"),
		"tlsSettings": configTLS, "realitySettings": configReality,
		"tcpSettings": configTCP, "rawSettings": configTCP,
		"wsSettings": configWebSocket, "httpupgradeSettings": configWebSocket,
		"grpcSettings": configGRPC, "xhttpSettings": xhttp, "splithttpSettings": xhttp,
		"hysteriaSettings": configHysteriaTransport, "finalmask": configFinalMask, "sockopt": configSockopt,
	}
}

func validConfigStream(value any) bool {
	return configObject(nil, configStreamOptions(true))(value)
}

func validConfigDownloadStream(value any) bool {
	fields := configStreamOptions(false)
	delete(fields, "sockopt")
	return configObject(configEndpointFields, fields)(value)
}
