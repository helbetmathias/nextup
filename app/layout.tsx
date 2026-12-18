import "./font.css";
import "./styles.css";
export const metadata = {
  title: "NextUp · Recommendations",
  description: "Your personal movie and series catalogs",
  robots: { index: false, follow: false },
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
