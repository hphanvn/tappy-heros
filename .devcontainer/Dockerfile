# =============================================================================
# Tappy Heroes — Dev Container for ESP32-S3 (WT32-SC01 Plus) PlatformIO builds
# =============================================================================
# Base: Microsoft Python dev-container (Debian-based, includes Python 3)
FROM mcr.microsoft.com/devcontainers/python:1-3.12-bookworm

# Avoid interactive prompts during package installation
ENV DEBIAN_FRONTEND=noninteractive

# ---- System dependencies ---------------------------------------------------
# Remove the Yarn apt repo that ships in the base image — its GPG key is
# expired/unavailable and causes `apt-get update` to fail.
RUN rm -f /etc/apt/sources.list.d/yarn.list

RUN apt-get update && apt-get install -y --no-install-recommends \
        # USB/serial support for flashing the ESP32
        udev \
        # Build essentials
        build-essential \
        git \
        curl \
        # Code formatting
        clang-format \
        # PlatformIO occasionally needs these for toolchain downloads
        libffi-dev \
        libssl-dev \
    && apt-get clean \
    && rm -rf /var/lib/apt/lists/*

# ---- PlatformIO Core (CLI) -------------------------------------------------
RUN pip install --no-cache-dir platformio

# Pre-install the Espressif 32 platform + Arduino framework so the first
# build inside the container doesn't have to download ~800 MB of toolchains.
# These are best-effort; if they fail the first `pio run` will fetch them.
RUN pio pkg install --global --platform "espressif32" || true
RUN pio pkg install --global --tool "tool-esptoolpy" || true

# ---- Default shell ----------------------------------------------------------
ENV SHELL=/bin/bash

