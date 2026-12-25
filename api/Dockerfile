FROM python:3.13-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 HOME=/tmp
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
USER 10001
CMD ["sh","-c","python manage.py migrate --noinput && exec gunicorn acadex.wsgi:application --bind 0.0.0.0:8000 --workers 2 --threads 4"]
