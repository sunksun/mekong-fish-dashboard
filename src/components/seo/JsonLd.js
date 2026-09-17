/**
 * ฝัง structured data (JSON-LD) ลงใน HTML
 * ใช้ได้เฉพาะใน Server Component เพื่อให้ Googlebot เห็นตั้งแต่ HTML ชุดแรก
 */
export default function JsonLd({ data }) {
  if (!data) return null;
  const payload = Array.isArray(data) ? data : [data];
  return (
    <>
      {payload.map((item, i) => (
        <script
          key={i}
          type="application/ld+json"
          suppressHydrationWarning
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(item).replace(/</g, '\\u003c'),
          }}
        />
      ))}
    </>
  );
}
