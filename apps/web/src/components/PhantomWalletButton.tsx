"use client";

import { useEffect, useState } from "react";

interface PhantomProvider {
  isPhantom?: boolean;
  publicKey?: { toString(): string };
  connect: (opts?: { onlyIfTrusted?: boolean }) => Promise<{
    publicKey: { toString(): string };
  }>;
  disconnect: () => Promise<void>;
  signMessage?: (
    message: Uint8Array,
    display?: string
  ) => Promise<{ signature: Uint8Array }>;
}

declare global {
  interface Window {
    solana?: PhantomProvider;
  }
}

interface PhantomWalletButtonProps {
  walletAddress: string | null;
  onWalletChange: (address: string | null) => void;
}

export default function PhantomWalletButton({
  walletAddress,
  onWalletChange,
}: PhantomWalletButtonProps) {
  const [hasPhantom, setHasPhantom] = useState(false);
  const [connecting, setConnecting] = useState(false);

  useEffect(() => {
    const provider = typeof window !== "undefined" ? window.solana : undefined;
    if (provider?.isPhantom) {
      setHasPhantom(true);
      provider
        .connect({ onlyIfTrusted: true })
        .then((res) => onWalletChange(res.publicKey.toString()))
        .catch(() => {});
    }
  }, [onWalletChange]);

  async function handleConnect() {
    const provider = window.solana;
    if (!provider?.isPhantom) {
      window.open("https://phantom.app/", "_blank", "noreferrer");
      return;
    }
    setConnecting(true);
    try {
      const res = await provider.connect();
      onWalletChange(res.publicKey.toString());
    } catch {
      // User rejected connection
    } finally {
      setConnecting(false);
    }
  }

  async function handleDisconnect() {
    try {
      await window.solana?.disconnect();
    } finally {
      onWalletChange(null);
    }
  }

  if (walletAddress) {
    const short = `${walletAddress.slice(0, 4)}...${walletAddress.slice(-4)}`;
    return (
      <button
        onClick={handleDisconnect}
        title="Click to disconnect Phantom Owner Wallet"
        className="rounded-full border border-violet-500/40 bg-violet-500/15 px-3 py-1 font-mono text-xs text-violet-200 transition hover:bg-violet-500/25"
      >
        👻 Owner: {short} ✕
      </button>
    );
  }

  return (
    <button
      onClick={handleConnect}
      disabled={connecting}
      className="rounded-full border border-violet-500/40 bg-violet-600/20 px-3 py-1 font-mono text-xs font-semibold text-violet-200 transition hover:bg-violet-600/35 disabled:opacity-50"
    >
      {connecting
        ? "Connecting..."
        : hasPhantom
        ? "👻 Connect Phantom (Owner)"
        : "👻 Install / Connect Phantom"}
    </button>
  );
}
