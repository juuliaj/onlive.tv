# Adds curl to MediaMTX's ffmpeg-flavored Alpine image so the
# runOnAvailable / runOnUnavailable / runOnRecordSegmentComplete hooks
# can call the backend's webhook endpoints. The stock bluenviron/mediamtx
# image is FROM scratch and has no shell/curl at all.
FROM bluenviron/mediamtx:latest-ffmpeg
RUN apk add --no-cache curl
