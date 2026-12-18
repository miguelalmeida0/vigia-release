# Vigia hosted release

Build with `docker build -t vigia .` and run with `docker run --rm -p 127.0.0.1:10000:10000 vigia`. The app serves the UI, starts the cyber collector and exposes the forecast, satellite and care APIs. The container runs as an unprivileged user, honours PORT and exposes /healthz for process checks. This endpoint says nothing about upstream feed status. Inspect Sources in the app for that.

The hosted configuration removes access to the portable app and source ZIP. Browser assets and any published data remain accessible to anyone with the public URL. Keep secrets in the hosting provider's environment settings. The Docker image includes GDAL, curl, NumPy, rasterio, Pillow and cryptography. The full PyTorch semantic search engine and its model weights require a separate larger machine. Sentinel-2 inspection works independently. Cloudflare Radar and TomTom require optional provider keys.

On a free instance the process can sleep, and local files can disappear at restart or redeploy. Background collection and forecast verification require an active server. Shared rooms and local history are temporary. Keep personal information and sensitive case data out of this instance.

Compact collector mode stores complete EPSS snapshots on disk, refreshes them one at a time, and keeps only CISA matches in RAM. The previous and current provider counts refer to the unfiltered data. Stored snapshots are rejoined on new catalogue IDs.
