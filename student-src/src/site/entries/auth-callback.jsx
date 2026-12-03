import { mount } from '../boot';
import AuthCallback from '../pages/AuthCallback';
import { finishGoogleLogin } from '../pages/authCallback/finish';

// the session first, before anything is drawn
const outcome = finishGoogleLogin();
mount(() => <AuthCallback outcome={outcome} />);
