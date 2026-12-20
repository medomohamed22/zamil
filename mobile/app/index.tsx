import { useAuth } from "~/store/auth";
import { ChatScreen } from "~/screens/ChatScreen";
import { SignInScreen } from "~/screens/SignInScreen";

export default function Home() {
  const status = useAuth((s) => s.status);
  return status === "signedIn" ? <ChatScreen /> : <SignInScreen />;
}
