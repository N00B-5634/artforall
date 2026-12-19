/**
 * Cryptocurrency conversion & QR code utilities
 */

export interface CryptoRates {
  BTC: number; // USD per BTC
  XMR: number; // USD per XMR
  ETH: number; // USD per ETH
}

export const FALLBACK_RATES: CryptoRates = {
  BTC: 65420,
  XMR: 165.50,
  ETH: 3480
};

let cachedRates: CryptoRates = { ...FALLBACK_RATES };
let lastFetchTime = 0;

export async function fetchLiveCryptoRates(): Promise<CryptoRates> {
  const now = Date.now();
  // Cache rates for 5 minutes
  if (now - lastFetchTime < 300000) {
    return cachedRates;
  }

  try {
    const res = await fetch(
      "https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,monero,ethereum&vs_currencies=usd"
    );
    if (res.ok) {
      const data = await res.json();
      if (data.bitcoin?.usd) cachedRates.BTC = data.bitcoin.usd;
      if (data.monero?.usd) cachedRates.XMR = data.monero.usd;
      if (data.ethereum?.usd) cachedRates.ETH = data.ethereum.usd;
      lastFetchTime = now;
    }
  } catch (e) {
    console.warn("Using cached fallback crypto exchange rates", e);
  }
  return cachedRates;
}

export function convertUsdToCrypto(usdAmount: number, symbol: "BTC" | "XMR" | "ETH", rates: CryptoRates = cachedRates): string {
  const rate = rates[symbol] || FALLBACK_RATES[symbol];
  if (!rate || rate <= 0) return "0";
  const cryptoVal = usdAmount / rate;

  if (symbol === "BTC") {
    return cryptoVal < 0.0001 ? cryptoVal.toFixed(8) : cryptoVal.toFixed(6);
  } else if (symbol === "XMR") {
    return cryptoVal.toFixed(4);
  } else {
    return cryptoVal.toFixed(5);
  }
}

export function generateCryptoUri(address: string, symbol: "BTC" | "XMR" | "ETH", amountCrypto?: string): string {
  if (!address) return "";
  const cleanAddr = address.trim();
  if (symbol === "BTC") {
    return amountCrypto ? `bitcoin:${cleanAddr}?amount=${amountCrypto}` : `bitcoin:${cleanAddr}`;
  } else if (symbol === "XMR") {
    return amountCrypto ? `monero:${cleanAddr}?tx_amount=${amountCrypto}` : `monero:${cleanAddr}`;
  } else if (symbol === "ETH") {
    return amountCrypto ? `ethereum:${cleanAddr}?value=${amountCrypto}` : `ethereum:${cleanAddr}`;
  }
  return cleanAddr;
}

export function getQRCodeUrl(uri: string): string {
  if (!uri) return "";
  return `https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=10&data=${encodeURIComponent(uri)}`;
}
