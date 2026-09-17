/** หน้าระบบภายใน — กันไม่ให้ถูกจัดทำดัชนี เพื่อไม่ให้ไปแย่งอันดับหน้าเนื้อหาจริง */
export const metadata = {
  title: 'ไม่มีสิทธิ์เข้าถึง',
  robots: { index: false, follow: false },
};

export default function Layout({ children }) {
  return children;
}
