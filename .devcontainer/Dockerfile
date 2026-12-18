# Pinned by digest (tag 1-22-bookworm) so rebuilds give identical libraries and fonts; the docs
# screenshots (npm run docs:screenshots) only reproduce inside this image.
ARG BASE=mcr.microsoft.com/devcontainers/typescript-node@sha256:7c2e711a4f7b02f32d2da16192d5e05aa7c95279be4ce889cff5df316f251c1d

# Stage 1: build the Soar kernel + CLI from a release tag (the debug/working-memory features and
# their smoke tests need a real kernel). Bump SOAR_TAG to move to a newer release.
FROM ${BASE} AS soar-build
ARG SOAR_TAG=releases/9.6.5
RUN apt-get update \
    && apt-get install -y --no-install-recommends build-essential python3 python3-dev swig git ca-certificates \
    && rm -rf /var/lib/apt/lists/*
RUN git clone --depth 1 --branch ${SOAR_TAG} https://github.com/SoarGroup/Soar /soar-src \
    && cd /soar-src \
    && python3 scons/scons.py --opt --scu kernel cli scripts

# Stage 2: the development image.
FROM ${BASE}
# Electron (VS Code integration tests, screenshots) needs these; fonts-dejavu-core is the fixed
# font the screenshots are rendered with.
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        dbus-x11 libdbus-1-3 libgbm1 libasound2 libgtk-3-0 libnss3 libxss1 xvfb xauth fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/*

# SOAR_EXECUTABLE is what test/debug/soar-smoke.test.ts and the launch settings look for.
COPY --from=soar-build /soar-src/out /opt/soar
ENV SOAR_EXECUTABLE=/opt/soar/soar
