// SecureStore versi pratinjau web (localStorage). Di HP memakai Keychain/Keystore asli.
export const getItemAsync = async (k) => window.localStorage.getItem(k);
export const setItemAsync = async (k, v) => window.localStorage.setItem(k, v);
export const deleteItemAsync = async (k) => window.localStorage.removeItem(k);
