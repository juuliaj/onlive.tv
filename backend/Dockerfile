# Development image for the FastAPI app.
# Expects requirements.txt and app/main.py (exposing `app`) in this folder.
FROM python:3.12-slim
WORKDIR /app
ENV PYTHONUNBUFFERED=1

# ffmpeg is used to extract a video's first frame as its catalog thumbnail.
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY . .
EXPOSE 8000

CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8000", "--reload"]
