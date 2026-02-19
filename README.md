# pswap-web-client-testing

This project is a Next.js application that demonstrates the usage of the PSWAP note using Miden Web Client SDK.

## Prerequisites

-   Node.js (v18 or later recommended)
-   npm

## Installation

This project includes a vendored version of the `@miden-sdk/miden-sdk` package located in `./lib/miden-sdk.tgz`. This ensures the project is self-contained and does not require building the SDK from source.

To install dependencies:

```bash
npm install
```

## Running Development Server

To start the development server:

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

## Project Structure

-   `src/`: Application source code.
-   `lib/`: Contains vendored `miden-sdk.tgz`.
-   `public/`: Static assets.

## Notes on Miden SDK

The `@miden-sdk/miden-sdk` dependency in `package.json` points to the local tarball:

```json
"@miden-sdk/miden-sdk": "file:./lib/miden-sdk.tgz"
```

If you need to update the SDK, you must replace `lib/miden-sdk.tgz` with a new build artifact and re-run `npm install`.
