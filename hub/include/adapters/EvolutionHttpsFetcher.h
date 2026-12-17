// =============================================================================
// Evolution HTTPS fetcher — CDN → buffer (device). Sim uses SyntheticEvolutionFetcher.
// Mirrors HttpWavStreamer TLS pattern (WiFiClientSecure + setInsecure).
// =============================================================================
#pragma once

#include "domain/EvolutionAssetStore.h"
#include "adapters/SyntheticEvolutionFetcher.h"
#include "board/Log.h"

#include <cstdint>
#include <cstring>

#if defined(ARDUINO) && !defined(TH_HUB_SIM)
#include <HTTPClient.h>
#include <WiFiClientSecure.h>
#include <WiFiClient.h>
#include <Arduino.h>
#endif

#if defined(TH_HUB_SIM) && !defined(_WIN32)
#include <cstdlib>
#include <netdb.h>
#include <strings.h>
#include <sys/socket.h>
#include <sys/time.h>
#include <unistd.h>
#endif

namespace tappyheroes::adapters {

/// Max THIMG1 / wav we accept into a slab or store slot.
static constexpr size_t kEvoHttpsMaxBytes = tappyheroes::domain::kEvoMaxAssetBytes;

/**
 * EvolutionFetchIoFn for device builds.
 * Sets io->httpCode on failure (403 → SYNC_REQUEST path in coordinator).
 */
inline bool httpsEvolutionFetch(const char* url, uint8_t* out, size_t outCap, size_t& outLen,
                                tappyheroes::domain::EvolutionFetchIo* io) {
    outLen = 0;
    if (!url || !out || outCap == 0) return false;
    if (io) io->httpCode = 0;

#if !defined(ARDUINO) || defined(TH_HUB_SIM)
    // Native / hub-sim: keep synthetic plates so CI stays offline-friendly.
    // Wrap synthetic to EvolutionFetchIoFn shape.
    return syntheticEvolutionFetch(url, out, outCap, outLen, nullptr);
#else
    if (std::strncmp(url, "https://", 8) != 0 && std::strncmp(url, "http://", 7) != 0) {
        return false;
    }
    const bool isHttps = (std::strncmp(url, "https://", 8) == 0);
    WiFiClientSecure tlsClient;
    WiFiClient plainClient;
    if (isHttps) {
        tlsClient.setInsecure();
        tlsClient.setTimeout(15000);
    }
    HTTPClient http;
    http.setConnectTimeout(8000);
    http.setTimeout(15000);
    const bool began = isHttps ? http.begin(tlsClient, url) : http.begin(plainClient, url);
    if (!began) {
        if (io) io->httpCode = -1;
        return false;
    }
    const int code = http.GET();
    if (io) io->httpCode = code;
    if (code != HTTP_CODE_OK) {
        // Surface status for coordinator logs (404 = missing CDN object from MemoryObjectStore).
        TH_LOGF("[Evolution] HTTPS GET %d for %s\n", code, url);
        http.end();
        return false;
    }
    const int contentLen = http.getSize();
    if (contentLen > 0 && static_cast<size_t>(contentLen) > kEvoHttpsMaxBytes) {
        http.end();
        return false;
    }
    if (contentLen > 0 && static_cast<size_t>(contentLen) > outCap) {
        http.end();
        return false;
    }

    WiFiClient* stream = http.getStreamPtr();
    size_t total = 0;
    const uint32_t start = millis();
    while (total < outCap && total < kEvoHttpsMaxBytes) {
        if (millis() - start > 20000) break;
        if (!stream->connected() && stream->available() == 0) break;
        const int avail = stream->available();
        if (avail <= 0) {
            delay(1);
            continue;
        }
        const size_t room = outCap - total;
        const size_t want =
            static_cast<size_t>(avail) > room ? room : static_cast<size_t>(avail);
        const int n = stream->readBytes(out + total, want);
        if (n <= 0) break;
        total += static_cast<size_t>(n);
        if (contentLen > 0 && total >= static_cast<size_t>(contentLen)) break;
    }
    http.end();
    if (contentLen > 0 && total != static_cast<size_t>(contentLen)) {
        outLen = 0;
        return false;
    }
    if (total == 0) return false;
    outLen = total;
    return true;
#endif
}

#if defined(TH_HUB_SIM) && !defined(_WIN32)
/// Hub sim: plain HTTP/1.0 GET (no TLS) so Collection exercises a real network fetch.
inline bool simHttpGet(const char* url, uint8_t* out, size_t outCap, size_t& outLen,
                       tappyheroes::domain::EvolutionFetchIo* io) {
    outLen = 0;
    if (io) io->httpCode = 0;
    if (!url || std::strncmp(url, "http://", 7) != 0 || !out || outCap < 64) return false;
    const char* hostStart = url + 7;
    const char* pathStart = std::strchr(hostStart, '/');
    char host[96]{};
    char port[8] = "80";
    const size_t hostLen = pathStart ? static_cast<size_t>(pathStart - hostStart) : std::strlen(hostStart);
    if (hostLen == 0 || hostLen >= sizeof(host)) return false;
    std::memcpy(host, hostStart, hostLen);
    if (char* colon = std::strchr(host, ':')) {
        *colon = '\0';
        std::snprintf(port, sizeof(port), "%s", colon + 1);
    }
    const char* path = pathStart ? pathStart : "/";

    addrinfo hints{};
    hints.ai_family = AF_UNSPEC;
    hints.ai_socktype = SOCK_STREAM;
    addrinfo* res = nullptr;
    if (getaddrinfo(host, port, &hints, &res) != 0 || !res) {
        if (io) io->httpCode = -1;
        return false;
    }
    int fd = -1;
    for (addrinfo* ai = res; ai; ai = ai->ai_next) {
        fd = socket(ai->ai_family, ai->ai_socktype, ai->ai_protocol);
        if (fd < 0) continue;
        timeval tv{};
        tv.tv_sec = 5;
        setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof(tv));
        setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &tv, sizeof(tv));
        if (connect(fd, ai->ai_addr, ai->ai_addrlen) == 0) break;
        close(fd);
        fd = -1;
    }
    freeaddrinfo(res);
    if (fd < 0) {
        if (io) io->httpCode = -1;
        return false;
    }
    char req[384];
    const int reqLen = std::snprintf(req, sizeof(req),
                                     "GET %s HTTP/1.0\r\nHost: %s\r\nConnection: close\r\n\r\n",
                                     path, host);
    if (reqLen <= 0 || static_cast<size_t>(reqLen) >= sizeof(req) ||
        send(fd, req, static_cast<size_t>(reqLen), 0) != reqLen) {
        close(fd);
        if (io) io->httpCode = -1;
        return false;
    }
    size_t total = 0;
    bool overflow = false;
    for (;;) {
        if (total >= outCap) {
            uint8_t sink[256];
            if (recv(fd, sink, sizeof(sink), 0) > 0) overflow = true;
            break;
        }
        const ssize_t n = recv(fd, out + total, outCap - total, 0);
        if (n <= 0) break;
        total += static_cast<size_t>(n);
    }
    close(fd);
    size_t headerEnd = 0;
    for (size_t i = 0; i + 3 < total; ++i) {
        if (out[i] == '\r' && out[i + 1] == '\n' && out[i + 2] == '\r' && out[i + 3] == '\n') {
            headerEnd = i + 4;
            break;
        }
    }
    if (headerEnd == 0 || total < 12 || std::strncmp(reinterpret_cast<char*>(out), "HTTP/", 5) != 0) {
        if (io) io->httpCode = -1;
        return false;
    }
    const char* sp = static_cast<const char*>(std::memchr(out, ' ', headerEnd));
    const int code = sp ? std::atoi(sp + 1) : -1;
    if (io) io->httpCode = code;
    long contentLen = -1;
    for (size_t i = 0; i + 17 <= headerEnd; ++i) {
        if (strncasecmp(reinterpret_cast<char*>(out + i), "\r\nContent-Length:", 17) == 0) {
            contentLen = std::strtol(reinterpret_cast<char*>(out + i + 17), nullptr, 10);
            break;
        }
    }
    if (code != 200) {
        TH_LOGF("[Evolution] SIM HTTP GET %d for %s\n", code, url);
        return false;
    }
    const size_t body = total - headerEnd;
    if (overflow || body == 0 || (contentLen >= 0 && static_cast<size_t>(contentLen) != body)) {
        return false;
    }
    std::memmove(out, out + headerEnd, body);
    outLen = body;
    return true;
}
#endif

/// True when collectionPlateFetch() cannot reach `url` in this build and synthesizes the
/// plate instead (native tests; hub sim for https:// — it has no TLS stack).
inline bool collectionPlateFetchIsSynthetic(const char* url) {
#if defined(ARDUINO) && !defined(TH_HUB_SIM)
    (void)url;
    return false;
#elif defined(TH_HUB_SIM) && !defined(_WIN32)
    return !(url && std::strncmp(url, "http://", 7) == 0);
#else
    (void)url;
    return true;
#endif
}

/// Collection / active-pet plate fetch: device HTTPS(S) GET, sim plain-HTTP GET, else synthetic.
inline bool collectionPlateFetch(const char* url, uint8_t* out, size_t outCap, size_t& outLen,
                                 tappyheroes::domain::EvolutionFetchIo* io) {
#if defined(TH_HUB_SIM) && !defined(_WIN32)
    if (!collectionPlateFetchIsSynthetic(url)) return simHttpGet(url, out, outCap, outLen, io);
#endif
    return httpsEvolutionFetch(url, out, outCap, outLen, io);
}

/// Bridge: EvolutionFetchFn → EvolutionFetchIoFn (ignores http code).
inline bool evolutionFetchIoFromLegacy(const char* url, uint8_t* out, size_t outCap, size_t& outLen,
                                       tappyheroes::domain::EvolutionFetchIo* io) {
    if (io) io->httpCode = 0;
    return syntheticEvolutionFetch(url, out, outCap, outLen, nullptr);
}

} // namespace tappyheroes::adapters
