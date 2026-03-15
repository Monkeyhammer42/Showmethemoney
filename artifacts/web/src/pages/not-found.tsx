import { Link } from "wouter";
import { AlertCircle, ArrowLeft } from "lucide-react";
import { Container } from "@/components/shared";

export default function NotFound() {
  return (
    <Container className="min-h-[70vh] flex flex-col items-center justify-center text-center">
      <div className="w-16 h-16 bg-slate-100 text-slate-400 rounded-2xl flex items-center justify-center mb-6">
        <AlertCircle className="w-8 h-8" />
      </div>
      <h1 className="text-4xl font-serif font-bold text-slate-900 tracking-tight">404 - Page Not Found</h1>
      <p className="mt-4 text-lg text-slate-600 max-w-md mx-auto">
        The page you are looking for doesn't exist or has been moved.
      </p>
      <Link 
        href="/" 
        className="mt-8 inline-flex items-center px-6 py-3 bg-primary hover:bg-primary/90 text-white rounded-xl font-medium transition-colors"
      >
        <ArrowLeft className="w-4 h-4 mr-2" /> Return to Homepage
      </Link>
    </Container>
  );
}
