# Job worker image: polls the Job table and runs the OSINT adapters.
# Third-party tools (holehe, GHunt, SpiderFoot, ...) are not part of the image;
# a job for an adapter whose tool is missing fails with
# EXTERNAL_DEPENDENCY_UNAVAILABLE until the tool is mounted and its *_PATH
# variable is set (see README.md).
FROM python:3.13-slim

ENV PYTHONUNBUFFERED=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never

WORKDIR /app
RUN pip install --no-cache-dir uv==0.11.32

# Dependencies first, so code changes reuse this layer.
COPY pyproject.toml uv.lock .python-version ./
RUN uv sync --frozen --no-dev --no-install-project

COPY meraglym ./meraglym

RUN useradd --system --uid 1001 --no-create-home worker
USER worker

CMD ["/app/.venv/bin/python", "-m", "meraglym.etl.worker"]
