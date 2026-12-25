FROM python:3.13-slim
WORKDIR /app
RUN pip install --no-cache-dir fastapi==0.116.1 httpx==0.28.1 numpy==2.3.2 python-dotenv==1.1.1 slowapi==0.1.9 uvicorn==0.35.0
COPY backend/*.py backend/
COPY deploy/help.json data/metadata.json
USER 10001
CMD ["uvicorn", "backend.main:app", "--host", "0.0.0.0", "--port", "8001"]
