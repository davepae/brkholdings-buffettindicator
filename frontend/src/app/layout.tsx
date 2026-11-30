import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Buffett Holdings and Indicator",
  description:
    "Berkshire Hathaway's holdings, trades and cash pile, alongside the Buffett indicator with stock and index overlays.",
};

// Applies the saved theme before paint to avoid a flash.
const themeScript = `try{var t=localStorage.getItem("theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
