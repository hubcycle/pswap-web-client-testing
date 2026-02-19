import type { NextConfig } from "next";

const nextConfig: NextConfig = {
    // Required headers for WASM atomics (SharedArrayBuffer)
    async headers() {
        return [
            {
                source: "/(.*)",
                headers: [
                    { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
                    { key: "Cross-Origin-Embedder-Policy", value: "require-corp" },
                ],
            },
        ];
    },

    webpack(config) {
        // Allow importing .wasm files
        config.experiments = {
            ...config.experiments,
            asyncWebAssembly: true,
        };
        return config;
    },
};

export default nextConfig;
