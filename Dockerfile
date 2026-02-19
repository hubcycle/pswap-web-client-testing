# ===========================================================================
# Stage 1: Build the Miden Web-Client WASM SDK
# ===========================================================================
FROM rust:1.90-bookworm AS wasm-builder

# System dependencies for building
RUN apt-get update && apt-get install -y \
    curl \
    build-essential \
    pkg-config \
    libssl-dev \
    && rm -rf /var/lib/apt/lists/*

# Install Node.js 22 + Yarn (needed for rollup build)
RUN curl -fsSL https://deb.nodesource.com/setup_22.x | bash - && \
    apt-get install -y nodejs && \
    npm install -g yarn

# Install wasm-pack and wasm-bindgen-cli
RUN cargo install wasm-pack && \
    rustup target add wasm32-unknown-unknown

# Copy the entire miden-client repo
WORKDIR /miden-client
COPY miden-client/ .

# Build the WASM SDK
WORKDIR /miden-client/crates/web-client
RUN yarn install --frozen-lockfile || yarn install
RUN yarn build

# ===========================================================================
# Stage 2: Build & Run the Next.js app
# ===========================================================================
FROM node:22-bookworm-slim AS app

WORKDIR /app

# Copy the built SDK
COPY --from=wasm-builder /miden-client/crates/web-client /miden-sdk

# Copy the app source
COPY swapp-web-client-testing/package.json ./package.json
COPY swapp-web-client-testing/tsconfig.json ./tsconfig.json
COPY swapp-web-client-testing/next.config.ts ./next.config.ts
COPY swapp-web-client-testing/src ./src

# Rewrite SDK path for Docker context
RUN node -e " \
    const pkg = require('./package.json'); \
    pkg.dependencies['@miden-sdk/miden-sdk'] = 'file:/miden-sdk'; \
    require('fs').writeFileSync('./package.json', JSON.stringify(pkg, null, 2)); \
    "

# Install dependencies
RUN npm install

# Expose Next.js dev server port
EXPOSE 3000

# Run in dev mode for easier debugging
CMD ["npm", "run", "dev", "--", "-H", "0.0.0.0"]
