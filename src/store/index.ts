import { configureStore } from '@reduxjs/toolkit';
import tripReducer from '../slices/tripSlice';
import userReducer from '../slices/userSlice';

const store = configureStore({
  reducer: {
    trip: tripReducer,
    user: userReducer,
  },
});

// Infer the `RootState` and `AppDispatch` types from the store itself
export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;

export default store;
