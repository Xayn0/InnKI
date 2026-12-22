FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 APP_ENV=production
# Railway's edge overwrites this header with the real client address, so guests can be told apart
# by it. Unset it when running the image anywhere else.
ENV CLIENT_IP_HEADER=X-Real-IP

WORKDIR /srv

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app ./app

RUN useradd --system --no-create-home innki
USER innki

EXPOSE 8000
# One worker on purpose: rate limits are counted in memory.
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --no-proxy-headers"]
