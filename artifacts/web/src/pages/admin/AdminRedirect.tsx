import { useEffect } from "react";
import { useLocation } from "wouter";

export default function AdminRedirect() {
  const [, setLocation] = useLocation();
  useEffect(() => {
    setLocation("/admin/watchlist");
  }, [setLocation]);
  return null;
}
