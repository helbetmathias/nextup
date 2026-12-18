export default {
  devIndicators: false,
  poweredByHeader: false,
  logging: { incomingRequests: false },
  experimental: { cpus: 2 },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
        ],
      },
      {
        // Login and SIMKL forms need a real Origin for local POSTs.
        // Keep referrers private on cross-site requests and all API paths.
        source: "/",
        headers: [{ key: "Referrer-Policy", value: "same-origin" }],
      },
    ];
  },
};
