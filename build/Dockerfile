FROM emscripten/emsdk:4.0.10
RUN apt-get update && apt-get install -y --no-install-recommends \
      build-essential m4 autoconf automake libtool pkg-config xz-utils bzip2 \
    && rm -rf /var/lib/apt/lists/*
