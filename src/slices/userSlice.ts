import { createSlice, PayloadAction } from "@reduxjs/toolkit";

export interface SanitizedUser {
  id: string;
  email?: string;
  ad?: string;
  soyad?: string;
  gender: string;
  dob?: string;
  role?: string;
}

interface UserState {
  user: SanitizedUser | null;
}

const initialState: UserState = {
  user: null,
};

// userSlice for storing sanitized user information
export const userSlice = createSlice({
  name: "user",
  initialState,
  reducers: {
    setUser: (state, action: PayloadAction<SanitizedUser | null>) => {
      state.user = action.payload;
    },
    clearUser: (state) => {
      state.user = null;
    },
  },
});

export const { setUser, clearUser } = userSlice.actions;

export default userSlice.reducer;
