package main

import (
	"bytes"
	"encoding/json"
	"strings"
	"testing"
)

const ordinaryXrayConfig = `{
  "log":{"loglevel":"warning"},
  "api":{"tag":"levik-api","listen":"127.0.0.1:47185","services":["StatsService"]},
  "dns":{"tag":"levik-dns","servers":[{"address":"https+local://1.1.1.1/dns-query","domains":["full:example.test"],"skipFallback":true},"https://9.9.9.9/dns-query"],"hosts":{"dns.quad9.net":"9.9.9.9"},"queryStrategy":"UseIP","disableFallbackIfMatch":true},
  "inbounds":[
    {"tag":"levik-tun-in","protocol":"tun","settings":{"name":"LevikVPN","desc":"Levik VPN","mtu":1500,"gateway":["10.89.0.1/30","fdfe:89::1/126"],"dns":["9.9.9.9"],"autoSystemRoutingTable":["0.0.0.0/1","128.0.0.0/1","::/1","8000::/1"],"autoOutboundsInterface":"Wi-Fi"},"sniffing":{"enabled":true,"destOverride":["http","tls","quic"],"routeOnly":true}},
    {"tag":"levik-health","protocol":"http","listen":"127.0.0.1","port":47186,"settings":{"allowTransparent":false,"accounts":[{"user":"levik-service","pass":"0123456789abcd0123456789abcd0123456789abcdabcdef"}]}}
  ],
  "outbounds":[
    {"tag":"node-a","protocol":"vless","settings":{"vnext":[{"address":"example.test","port":443,"users":[{"id":"12345678-1234-4abc-8cde-123456789abc","encryption":"none"}]}]},"streamSettings":{"network":"xhttp","security":"tls","tlsSettings":{"serverName":"example.test","fingerprint":"chrome","alpn":["h2","http/1.1"]},"xhttpSettings":{"host":"example.test","path":"/api/","mode":"packet-up","extra":{"sessionIDPlacement":"header","sessionIDKey":"X-Upload-Token","xPaddingObfsMode":true,"xPaddingBytes":"100-1000","uplinkHTTPMethod":"GET","xmux":{"maxConcurrency":"16-32","hKeepAlivePeriod":20000},"downloadSettings":{"address":"edge.example.test","port":443,"network":"xhttp","security":"tls","xhttpSettings":{"mode":"stream-one","path":"/download"}}}},"sockopt":{"domainStrategy":"UseIPv4v6"}},"mux":{"enabled":true,"concurrency":1}},
    {"tag":"levik-dns-out","protocol":"dns","settings":{}},
    {"tag":"direct","protocol":"freedom","settings":{"domainStrategy":"UseIP"},"streamSettings":{"sockopt":{"interface":"Wi-Fi"}}},
    {"tag":"levik-block","protocol":"blackhole","settings":{}}
  ],
  "routing":{"domainStrategy":"IPIfNonMatch","domainMatcher":"hybrid","rules":[
    {"type":"field","inboundTag":["levik-health"],"outboundTag":"node-a"},
    {"type":"field","inboundTag":["levik-tun-in"],"port":"53","outboundTag":"levik-dns-out"},
    {"type":"field","process":["Игра.exe"],"network":"tcp,udp","outboundTag":"direct","ruleTag":"process-bypass"},
    {"type":"field","domain":["geosite:category-ru","domain:example.test","regexp:^.+\\.ru$"],"outboundTag":"direct"},
    {"type":"field","ip":["geoip:ru","10.0.0.0/8","::1"],"outboundTag":"direct"}
  ]},
  "policy":{"system":{"statsInboundUplink":true,"statsInboundDownlink":true,"statsOutboundUplink":true,"statsOutboundDownlink":true}},
  "stats":{}
}`

func configTestObject(t *testing.T, encoded string) map[string]any {
	t.Helper()
	var object map[string]any
	if err := json.Unmarshal([]byte(encoded), &object); err != nil {
		t.Fatal(err)
	}
	return object
}

func encodeConfigTest(t *testing.T, object map[string]any) []byte {
	t.Helper()
	value, err := json.Marshal(object)
	if err != nil {
		t.Fatal(err)
	}
	return value
}

func requireServiceConfig(t *testing.T, input []byte) {
	t.Helper()
	validated, err := validatedXrayConfig(input)
	if err != nil {
		t.Fatalf("supported config rejected: %v", err)
	}
	again, err := validatedXrayConfig(validated)
	if err != nil || !bytes.Equal(validated, again) {
		t.Fatal("validated configuration is not deterministic")
	}
}

func TestValidatedXrayConfigAcceptsOrdinaryAndBoundGame(t *testing.T) {
	t.Run("ordinary XHTTP with physical binding and DNS", func(t *testing.T) {
		requireServiceConfig(t, []byte(ordinaryXrayConfig))
	})

	t.Run("Game and authenticated service routes", func(t *testing.T) {
		root := configTestObject(t, ordinaryXrayConfig)
		root["api"] = configTestObject(t, `{"tag":"levik-api","services":["StatsService","RoutingService"]}`)
		proxy := `{"tag":"levik-service-api-in","listen":"127.0.0.1","port":47187,"protocol":"http","settings":{"allowTransparent":false,"accounts":[{"user":"levik-service","pass":"0123456789abcd0123456789abcd0123456789abcdabcdef"}]}}`
		serviceProbe := strings.NewReplacer("levik-service-api-in", "levik-service-endpoint-02-probe", "47187", "47202").Replace(proxy)
		game := `{"tag":"levik-game-probe-2","listen":"127.0.0.1","port":48002,"protocol":"socks","settings":{"auth":"password","accounts":[{"user":"levik-game","pass":"0123456789abcd0123456789abcd0123456789abcdabcdef"}],"udp":true,"ip":"127.0.0.1"}}`
		gameData := strings.NewReplacer("levik-game-probe-2", "levik-game-data-check", "48002", "47280").Replace(game)
		gameDirect := strings.NewReplacer("levik-game-probe-2", "levik-game-direct", "48002", "47279").Replace(game)
		for _, inbound := range []string{proxy, serviceProbe, game, gameData, gameDirect, strings.NewReplacer("levik-game-probe-2", "levik-game-probe-255", "48002", "48255").Replace(game)} {
			root["inbounds"] = append(root["inbounds"].([]any), configTestObject(t, inbound))
		}
		for _, outbound := range []string{
			`{"tag":"levik-game-multipath","protocol":"vless","settings":{"vnext":[{"address":"127.0.0.1","port":50816,"users":[{"id":"12345678-1234-4abc-8cde-123456789abc","encryption":"none"}]}]},"mux":{"enabled":false,"xudpConcurrency":-1},"streamSettings":{"sockopt":{"interface":"Loopback Pseudo-Interface 1"}}}`,
			`{"tag":"levik-service-default","protocol":"loopback","settings":{"inboundTag":"levik-service-default-in"}}`,
			`{"tag":"levik-game-block","protocol":"blackhole","settings":{}}`,
		} {
			root["outbounds"] = append(root["outbounds"].([]any), configTestObject(t, outbound))
		}
		dns := root["dns"].(map[string]any)
		dns["servers"] = append(dns["servers"].([]any), configTestObject(t,
			`{"address":"tcp://[2606:4700:4700::1111]","domains":["full:game.example.test"],"tag":"levik-service-rule-0-dns","skipFallback":true,"finalQuery":true}`))
		routing := root["routing"].(map[string]any)
		routing["rules"] = append(routing["rules"].([]any),
			configTestObject(t, `{"type":"field","inboundTag":["levik-service-api-in"],"outboundTag":"levik-api"}`),
			configTestObject(t, `{"type":"field","inboundTag":["levik-game-direct"],"ip":["0.0.0.0/0"],"port":"1-52,54-852,854-65535","network":"udp","outboundTag":"direct"}`))
		routing["balancers"] = []any{configTestObject(t,
			`{"tag":"levik-game-udp","selector":["levik-game-block"],"strategy":{"type":"random"}}`)}
		requireServiceConfig(t, encodeConfigTest(t, root))
	})

	t.Run("Hysteria and Guest", func(t *testing.T) {
		for _, outbound := range []string{
			`{"tag":"node-a","protocol":"hysteria","settings":{"version":2,"address":"hy.example.test","port":443},"streamSettings":{"network":"hysteria","security":"tls","tlsSettings":{"serverName":"hy.example.test","allowInsecure":false,"alpn":["h3"]},"hysteriaSettings":{"version":2,"auth":"synthetic","udpIdleTimeout":60},"finalmask":{"udp":[{"type":"salamander","settings":{"password":"synthetic"}}]}}}`,
			`{"tag":"node-a","protocol":"shadowsocks","settings":{"servers":[{"address":"192.168.42.10","port":1080,"method":"aes-256-gcm","password":"synthetic"}]}}`,
			`{"tag":"node-a","protocol":"trojan","settings":{"servers":[{"address":"edge.example.test","port":443,"password":"synthetic"}]},"streamSettings":{"network":"grpc","security":"tls","tlsSettings":{"serverName":"edge.example.test","fingerprint":"chrome"},"grpcSettings":{"serviceName":"vpn","multiMode":true}}}`,
			`{"tag":"node-a","protocol":"vmess","settings":{"vnext":[{"address":"edge.example.test","port":443,"users":[{"id":"12345678-1234-4abc-8cde-123456789abc","alterId":0,"security":"auto"}]}]},"streamSettings":{"network":"tcp","security":"none","tcpSettings":{"header":{"type":"http","request":{"path":["/vpn"],"headers":{"Host":["example.test"]}}}}}}`,
		} {
			root := configTestObject(t, ordinaryXrayConfig)
			root["outbounds"].([]any)[0] = configTestObject(t, outbound)
			requireServiceConfig(t, encodeConfigTest(t, root))
		}
	})
}

func TestValidatedXrayConfigRejectsUnsupportedCapabilities(t *testing.T) {
	tests := map[string]struct{ old, replacement string }{
		"arbitrary root":          {`"stats":{}`, `"stats":{},"observatory":{}`},
		"duplicate root":          {`"stats":{}`, `"stats":{},"stats":{}`},
		"case folding root":       {`"stats":{}`, `"stats":{},"Stats":{}`},
		"case folding nested":     {`"path":"/api/"`, `"path":"/api/","Path":"/other/"`},
		"logging destination":     {`"loglevel":"warning"`, `"loglevel":"warning","error":"unexpected.log"`},
		"unknown TUN adapter":     {`"name":"LevikVPN"`, `"name":"DifferentVPN"`},
		"TUN adapter not bound":   {`"autoOutboundsInterface":"Wi-Fi"`, `"autoOutboundsInterface":"auto"`},
		"unexpected route":        {`"128.0.0.0/1"`, `"10.0.0.0/8"`},
		"DNS socket path":         {`"https://9.9.9.9/dns-query"`, `"file:///resolver"`},
		"unauthenticated health":  {`"allowTransparent":false,"accounts":[{"user":"levik-service","pass":"0123456789abcd0123456789abcd0123456789abcdabcdef"}]`, `"allowTransparent":false`},
		"external ingress":        {`"listen":"127.0.0.1","port":47186`, `"listen":"0.0.0.0","port":47186`},
		"wrong probe port":        {`"port":47186`, `"port":48186`},
		"direct mutation API":     {`"services":["StatsService"]`, `"services":["StatsService","RoutingService"]`},
		"unexpected API binding":  {`"127.0.0.1:47185"`, `"127.0.0.1:48185"`},
		"unexpected local source": {`"address":"example.test","port":443`, `"address":"127.0.0.1","port":1`},
		"TLS certificate path":    {`"fingerprint":"chrome"`, `"fingerprint":"chrome","certificates":[{"certificateFile":"unexpected.pem"}]`},
		"external rule file":      {`"geosite:category-ru"`, `"ext:custom.dat:region"`},
		"custom socket control":   {`"domainStrategy":"UseIPv4v6"`, `"domainStrategy":"UseIPv4v6","dialerProxy":"arbitrary"`},
		"download socket option":  {`"mode":"stream-one","path":"/download"`, `"mode":"stream-one","path":"/download","sockopt":{}`},
	}
	for name, tc := range tests {
		t.Run(name, func(t *testing.T) {
			bad := strings.Replace(ordinaryXrayConfig, tc.old, tc.replacement, 1)
			if bad == ordinaryXrayConfig {
				t.Fatal("negative fixture target missing")
			}
			if _, err := validatedXrayConfig([]byte(bad)); err == nil {
				t.Fatal("unsupported configuration accepted")
			}
		})
	}
}

func TestValidatedXrayConfigRejectsMalformedAndOversizedJSON(t *testing.T) {
	for _, input := range [][]byte{
		nil, []byte("[{}]"), []byte("{\"stats\":null}"), []byte(ordinaryXrayConfig + " {}"),
		[]byte(strings.Repeat("[", 40) + strings.Repeat("]", 40)),
		bytes.Repeat([]byte{' '}, maxXrayConfigBytes+1),
		append([]byte(ordinaryXrayConfig), 0xff),
	} {
		if _, err := validatedXrayConfig(input); err == nil {
			t.Fatal("malformed configuration accepted")
		}
	}
}

func TestMeteredLteDedicatedDialer(t *testing.T) {
	entry := "levik-server-1-1234567890"
	doc := configTestObject(t, strings.ReplaceAll(ordinaryXrayConfig, "node-a", entry))
	exit := configTestObject(t, `{"tag":"levik-lte-personal","protocol":"vless","settings":{"vnext":[{"address":"private.example","port":10443,"users":[{"id":"12345678-1234-4abc-8cde-123456789abc","encryption":"none"}]}]},"streamSettings":{"network":"xhttp","security":"reality","sockopt":{"dialerProxy":"levik-server-1-1234567890"}}}`)
	doc["outbounds"] = append(doc["outbounds"].([]any), exit)
	requireServiceConfig(t, encodeConfigTest(t, doc))
	exit["tag"] = "alien"
	if _, err := validatedXrayConfig(encodeConfigTest(t, doc)); err == nil {
		t.Fatal("foreign outbound may not chain")
	}
	exit["tag"] = "levik-lte-personal"
	exit["streamSettings"].(map[string]any)["sockopt"] = map[string]any{"dialerProxy": "levik-server-2-0000000000"}
	if _, err := validatedXrayConfig(encodeConfigTest(t, doc)); err == nil {
		t.Fatal("non-primary dialer was accepted")
	}
}
