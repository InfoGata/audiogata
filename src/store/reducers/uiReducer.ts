import { createSlice, PayloadAction } from "@reduxjs/toolkit";

interface UiState {
  navbarOpen: boolean;
  trackLoading: boolean;
  chatOpen: boolean;
}

const initialState: UiState = {
  navbarOpen: false,
  trackLoading: false,
  chatOpen: false,
};

const uiSlice = createSlice({
  name: "ui",
  initialState,
  reducers: {
    toggleNavbar: (state) => {
      return {
        ...state,
        navbarOpen: !state.navbarOpen,
      };
    },
    setNavbarOpen: (state, action: PayloadAction<boolean>) => {
      state.navbarOpen = action.payload;
    },
    setChatOpen: (state, action: PayloadAction<boolean>) => {
      state.chatOpen = action.payload;
    },
    setTrackLoading: (state, action: PayloadAction<boolean>) => {
      return {
        ...state,
        trackLoading: action.payload,
      };
    },
  },
});

export const { toggleNavbar, setTrackLoading, setNavbarOpen, setChatOpen } =
  uiSlice.actions;
export default uiSlice.reducer;
