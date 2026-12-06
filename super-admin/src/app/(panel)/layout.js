import Sidebar from "../../../components/Sidebar";
import Header from "../../../components/Header";
import "../globals.css";

export default function PanelLayout({ children }) {
  return (
    <div className="flex h-screen bg-gray-100 dark:bg-slate-950 transition-colors">
      <Sidebar />
      {/* min-w-0: flex child-কে কনটেন্টের চেয়ে সরু হতে দেয় — নাহলে মোবাইলে
          চওড়া কনটেন্ট (ট্যাব, টেবিল, লম্বা শব্দ) পুরো পেজকে পাশে স্ক্রল করায় */}
      <div className="flex min-w-0 flex-1 flex-col">
        <Header />
        <main className="flex-1 overflow-auto p-2 sm:p-4">{children}</main>
      </div>
    </div>
  );
}
