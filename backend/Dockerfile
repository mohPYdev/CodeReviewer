FROM node:24-slim
# Toolchain is a fallback for building better-sqlite3 when no prebuilt binary is available.
# python3-venv hosts Semgrep (static analysis stage of reviews).
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 python3-venv make g++ \
 && rm -rf /var/lib/apt/lists/*

# Pinned so the same snippet always gets the same static analysis results.
ARG SEMGREP_VERSION=1.187.0
RUN python3 -m venv /opt/semgrep \
 && /opt/semgrep/bin/pip install --no-cache-dir "semgrep==${SEMGREP_VERSION}" \
 && ln -s /opt/semgrep/bin/semgrep /usr/local/bin/semgrep
ENV SEMGREP_SEND_METRICS=off

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# Per-language rule files + manifest (ruleset hash), derived from the pinned ruleset.
RUN /opt/semgrep/bin/python semgrep/split_rules.py semgrep/rules/p-default.yml /opt/semgrep-rules
EXPOSE 3000
CMD ["npm", "run", "dev"]
