import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useAuth } from "../../contexts/AuthContext";
import { LoginForm } from "../../components/LoginForm";
import { motion } from "motion/react";
import { checkUsersExist } from "../../api/auth";
import { getStoredAccessToken } from "../../api/client";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronLeft } from "lucide-react";
import { toast } from "../__root";
import {
  getApiBaseUrl,
  isNativeCapacitor,
  setSavedServerUrl,
} from "../../lib/serverUrl";

export const Route = createFileRoute("/login/")({
  component: LoginPage,
});

function LoginPage() {
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [hasCheckedUsers, setHasCheckedUsers] = useState(false);
  const [connectionError, setConnectionError] = useState(false);
  const isNative = isNativeCapacitor();
  const [serverUrlInput, setServerUrlInput] = useState(() => getApiBaseUrl());

  useEffect(() => {
    if (hasCheckedUsers) {
      return;
    }

    const checkUsers = async () => {
      try {
        const result = await checkUsersExist();
        setHasCheckedUsers(true);
        setConnectionError(false);
        if (!result.users_exist) {
          navigate({ to: "/initialize", replace: true });
        }
      } catch (error) {
        console.error("Failed to check if users exist:", error);
        setHasCheckedUsers(true);
        setConnectionError(true);
      }
    };

    checkUsers();
  }, [hasCheckedUsers, navigate]);

  useEffect(() => {
    const hasToken = !isNative || Boolean(getStoredAccessToken());
    if (!authLoading && isAuthenticated && hasToken) {
      navigate({ to: "/" });
    }
  }, [isAuthenticated, authLoading, isNative, navigate]);

  const handleLoginSuccess = () => {
    queryClient.removeQueries({ predicate: (q) => q.state.status === "error" });
    queryClient.invalidateQueries();
    navigate({ to: "/" });
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#181818] p-4 pt-[calc(env(safe-area-inset-top,0px)+1rem)] pb-[calc(env(safe-area-inset-bottom,0px)+1rem)]">
      <button
        type="button"
        onClick={() => navigate({ to: "/" })}
        aria-label="Back to home"
        className="fixed top-[calc(env(safe-area-inset-top,0px)+1rem)] left-4 z-20 inline-flex size-10 items-center justify-center rounded-2xl border border-[#353333] bg-[#201f1f] text-white/80 hover:text-white hover:bg-[#262626] transition-colors cursor-pointer"
      >
        <ChevronLeft className="size-4.5" />
      </button>
      <div className="w-full max-w-[500px]">
        <motion.div
          layout
          initial={{ opacity: 0, y: 5, filter: "blur(8px)" }}
          animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
          transition={{
            opacity: { duration: 0.25, ease: [0.4, 0, 0.2, 1] },
            y: { duration: 0.25, ease: [0.4, 0, 0.2, 1] },
            filter: { duration: 0.25, ease: [0.4, 0, 0.2, 1] },
            layout: { type: "spring", stiffness: 400, damping: 25 },
          }}
          className="border border-[#353333] rounded-[45px] px-7 sm:px-10 py-10 sm:py-12"
          style={{
            background: "linear-gradient(0deg, #131313 0%, #161616 100%)",
            boxShadow: "0 25px 27.4px -10px rgba(0, 0, 0, 0.19)",
          }}
        >
          <div className="text-center mb-8">
            <h1 className="text-[39px] font-light text-white">{`{ vault }`}</h1>
          </div>

          {isNative && (
            <div className="mb-6 rounded-2xl border border-[#353333] bg-[#191919] p-3">
              <label
                htmlFor="vault-server-url"
                className="block text-[11px] uppercase tracking-wider text-[#919191] mb-1.5"
                style={{ fontFamily: '"IBM Plex Mono", monospace' }}
              >
                Vault Server URL
              </label>
              <div className="flex gap-2">
                <input
                  id="vault-server-url"
                  type="url"
                  value={serverUrlInput}
                  onChange={(e) => setServerUrlInput(e.target.value)}
                  placeholder="https://vault.dubstep.win"
                  className="flex-1 min-w-0 rounded-xl border border-[#353333] bg-[#141414] px-3 py-1.5 text-xs text-white outline-none focus:border-white/40"
                />
                <button
                  type="button"
                  onClick={() => {
                    setSavedServerUrl(serverUrlInput);
                    setHasCheckedUsers(false);
                    setConnectionError(false);
                    toast.success("Server URL updated");
                  }}
                  className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-white shrink-0 cursor-pointer"
                >
                  Apply
                </button>
              </div>
            </div>
          )}

          {connectionError ? (
            <div className="text-center space-y-4">
              <p className="text-red-400 text-sm">
                Unable to connect to the server
              </p>
              <button
                onClick={() => {
                  setHasCheckedUsers(false);
                  setConnectionError(false);
                }}
                className="px-4 py-2 text-sm text-white/60 hover:text-white transition-colors"
              >
                Retry
              </button>
            </div>
          ) : (
            <>
              <LoginForm onSubmitSuccess={handleLoginSuccess} />
              <div className="mt-6 text-center">
                <Link
                  to="/register"
                  className="text-white/60 hover:text-white text-sm transition-colors"
                >
                  Don't have an account? <span className="text-white underline">Sign up</span>
                </Link>
              </div>
            </>
          )}
        </motion.div>
      </div>
    </div>
  );
}
