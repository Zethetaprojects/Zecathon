interface LoadingScreenProps {
  message?: string;
  className?: string;
}

/** Zeckathon emblem flipping on its vertical axis, with an optional caption. */
export default function LoadingScreen({ message = 'Loading...', className = '' }: LoadingScreenProps) {
  return (
    <div className={`zk-loader ${className}`} role="status" aria-live="polite">
      <div className="zk-loader-stage">
        <img src="/zeckathon-emblem.png" alt="Zeckathon emblem" className="zk-loader-logo" />
      </div>
      <p className="zk-loader-text">{message}</p>
    </div>
  );
}
