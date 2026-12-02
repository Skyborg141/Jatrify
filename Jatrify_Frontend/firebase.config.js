// Firebase setup for Jatrify (project: jatrify)
// These values identify the Firebase project; they are not secret.
import { initializeApp } from "firebase/app";

const firebaseConfig = {
  apiKey: "AIzaSyCp3lT4XzHyhAkhcEx3llj2jl1b5kx0m18",
  authDomain: "jatrify.firebaseapp.com",
  projectId: "jatrify",
  storageBucket: "jatrify.firebasestorage.app",
  messagingSenderId: "127727480003",
  appId: "1:127727480003:web:fa0134522726bba17ec676",
  measurementId: "G-0JXSXQJ4J7"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
export default app;
