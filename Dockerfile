FROM python:3.14-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 ATLAS_DATA=/data
WORKDIR /app
COPY accounts/requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt && useradd --uid 10001 --create-home reader && mkdir /data && chown reader:reader /data
COPY . /src
RUN python /src/accounts/assemble.py /src /app && cp /src/accounts/start.sh /app/start.sh
USER reader
EXPOSE 8000
CMD ["sh", "/app/start.sh"]
