FROM python:3.13-slim@sha256:8ecf205d1da0963036b80808e1d91b2a92c6eb305ecf9e663b5b4934e33d0f1f
WORKDIR /app
RUN pip install --no-cache-dir fastapi==0.168.5 starlette==1.11.2 numpy==2.3.2 uvicorn==0.35.0 onnxruntime==1.23.2 tokenizers==0.22.1 && pip uninstall -y pip
ARG MODEL=https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2/resolve/1110a243fdf4706b3f48f1d95db1a4f5529b4d41
ADD --checksum=sha256:b941bf19f1f1283680f449fa6a7336bb5600bdcd5f84d10ddc5cd72218a0fd21 ${MODEL}/onnx/model_quint8_avx2.onnx /app/model.onnx
ADD ${MODEL}/tokenizer.json /app/tokenizer.json
RUN python -c "import hashlib; b=open('tokenizer.json','rb').read(); assert hashlib.sha1(b'blob %d\\0'%len(b)+b).hexdigest()=='cb202bfe2e3c98645018a6d12f182a434c9d3e02'" && chmod 444 model.onnx tokenizer.json
COPY src/lib/chatbot/scraped_data.ts deploy/help.json deploy/local_inference.py ./
USER 10001
CMD ["uvicorn", "local_inference:app", "--host", "0.0.0.0", "--port", "8001", "--no-access-log"]
