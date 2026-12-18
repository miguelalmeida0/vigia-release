FROM python:3.12-slim-bookworm
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 GDAL_CACHEMAX=20 MALLOC_ARENA_MAX=2 MALLOC_TRIM_THRESHOLD_=65536 VIGIA_COMPACT_FEEDS=1
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates gdal-bin && apt-get clean && find /var/lib/apt/lists -type f -delete
WORKDIR /app
COPY requirements-hosted.txt ./
RUN --mount=type=secret,id=build_ca if [ -f /run/secrets/build_ca ]; then export PIP_CERT=/run/secrets/build_ca; fi; pip install --no-cache-dir --only-binary=:all: -r requirements-hosted.txt
RUN useradd --create-home --uid 10001 vigia && chown vigia:vigia /app
COPY --chown=vigia:vigia . .
ENV VIGIA_HOSTED=1
USER vigia
EXPOSE 10000
CMD ["sh","-c","exec python -B serve.py --host 0.0.0.0 --port \"${PORT:-10000}\""]
