FROM python:3.13-slim AS build
WORKDIR /src
RUN python -m venv /venv
ENV PATH=/venv/bin:$PATH
COPY requirements.txt ./
RUN --mount=type=cache,target=/root/.cache/pip pip install -r requirements.txt

FROM build AS test
COPY . .
RUN --mount=type=cache,target=/root/.cache/pip \
    if [ -f requirements-dev.txt ]; then pip install -r requirements-dev.txt; fi
RUN python -m unittest discover -s tests -t . && touch /tests-passed

FROM python:3.13-slim
ENV PATH=/venv/bin:$PATH PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
WORKDIR /srv
# Copying the marker makes the image depend on passing tests.
COPY --from=test /tests-passed /tests-passed
COPY --from=build /venv /venv
COPY app ./app
USER 10001
EXPOSE 8080
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8080", "--no-access-log"]
