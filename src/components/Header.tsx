import { Link, useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import type { RootState } from "../store";
import { clearUser } from "../slices/userSlice";
import AuthService from "../services/auth.service";
import "../styles/Header.css";

// Header component
export default function Header() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const user = useSelector((state: RootState) => state.user.user);

  const handleLogout = () => {
    AuthService.logout();
    dispatch(clearUser());
    navigate("/login");
  };

  return (
    <div className="custom-header">
      {/* Brand section */}
      <div className="brand">
        <div className="brand-text">BUSIFY</div>
      </div>

      {/* Navigation links */}
      <div className="link-container">
        <Link to="/" className="nav-link active">
          Anasayfa
        </Link>

        <Link to="#" className="nav-link active">
          Hakkımızda
        </Link>

        <Link to="#" className="nav-link active">
          İletişim
        </Link>

        <Link to="#" className="nav-link active">
          S.S.S.
        </Link>

        <Link to="/inquiry" className="nav-link active">
          Seferler
        </Link>
      </div>

      {/* Authentication links / session controls */}
      <div>
        {user ? (
          <>
            <span className="nav-link">{user.ad || user.email}</span>
            <button
              type="button"
              onClick={handleLogout}
              className="nav-link-register"
              style={{ border: "none", cursor: "pointer" }}
            >
              Çıkış Yap
            </button>
          </>
        ) : (
          <>
            <Link to="/login" className="nav-link-login">
              Giriş
            </Link>

            <Link to="/register" className="nav-link-register">
              Kayıt
            </Link>
          </>
        )}
      </div>
    </div>
  );
}
