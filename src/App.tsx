// src/App.tsx

import React, { useEffect } from "react";
import { BrowserRouter as Router, Route, Routes } from "react-router-dom";
import LoginPage from "./pages/LoginPage";
import HomePage from "./pages/HomePage";
import RegisterPage from "./pages/RegisterPage";
import Header from "./components/Header";
import InquiryPage from "./pages/InquiryPage";
import TripDetailsPage from "./pages/TripDetailsPage";
import PaymentPage from "./pages/PaymentPage";
import { Provider, useDispatch } from "react-redux";
import store from "./store/index";
import { clearUser, setUser } from "./slices/userSlice";
import AuthService, { getAuthToken, installAuthInterceptor } from "./services/auth.service";
import "./App.css";

const SessionBootstrap: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const dispatch = useDispatch();

  useEffect(() => {
    const eject = installAuthInterceptor(() => {
      dispatch(clearUser());
    });

    let active = true;
    if (getAuthToken()) {
      AuthService.getMe().then((user) => {
        if (!active) return;
        if (user) {
          dispatch(setUser(user));
        } else {
          dispatch(clearUser());
        }
      });
    }

    return () => {
      active = false;
      eject();
    };
  }, [dispatch]);

  return <>{children}</>;
};

// root app component
const App: React.FC = () => {
  return (
    <Provider store={store}>
      <SessionBootstrap>
        <Router>
          <Header />
          <Routes>
            <Route path='/login' element={<LoginPage />} />
            <Route path='/' element={<HomePage />} />
            <Route path='/register' element={<RegisterPage />} />
            <Route path='/inquiry' element={<InquiryPage />} />
            <Route
              path='/trip-details/:tripId'
              element={<TripDetailsPage tripId='' />}
            />
            <Route path='/payment' element={<PaymentPage />} />
          </Routes>
        </Router>
      </SessionBootstrap>
    </Provider>
  );
};

export default App;
