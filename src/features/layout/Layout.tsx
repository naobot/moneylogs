import { ReactNode } from "react";
import { useLocation } from "react-router-dom";
import MainNav from "./components/MainNav";
import Footer from "./components/Footer";
import { textDensity } from "@/utils/textDensity";

/** `banner`: news for the whole app (a new version is out), under the nav. */
const Layout = ({ children, banner }: { children: ReactNode; banner?: ReactNode }) => {
  const { pathname } = useLocation();
  return (
    <div className="Container">
      <MainNav />
      {banner}
      <div className="Content" data-text={textDensity(pathname)}>
        {children}
      </div>
      <Footer />
    </div>
  );
};

export default Layout;
