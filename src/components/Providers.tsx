"use client";

import { ReactNode, useState, useEffect } from "react";
import dynamic from "next/dynamic";

const MidenFiSignerProvider = dynamic(
    () => import("@miden-sdk/miden-wallet-adapter-react").then((mod) => mod.MidenFiSignerProvider),
    { ssr: false }
);

export function Providers({ children }: { children: ReactNode }) {
    const [mounted, setMounted] = useState(false);

    useEffect(() => {
        setMounted(true);
    }, []);

    if (!mounted) return null;

    return (
        <MidenFiSignerProvider>
            {children}
        </MidenFiSignerProvider>
    );
}
