import React, { useState } from "react";
import lotusBg from "../assets/lotus-bg.webp";

export const AtmosphericBackground: React.FC = () => {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-0 pointer-events-none overflow-hidden"
      style={{
        background:
          "radial-gradient(circle at 18% 15%, #EDF5EE 0%, #DFECE2 42%, #D3E4D7 100%)",
      }}
    >
      {!imgFailed && (
        <img
          src={lotusBg}
          alt=""
          decoding="async"
          fetchPriority="high"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover object-center select-none"
        />
      )}
      {/* Ultra-light contrast veil so lotus colors stay crisp while foreground cards pop */}
      <div
        className="absolute inset-0"
        style={{
          background:
            "linear-gradient(180deg, rgba(16, 44, 33, 0.05) 0%, rgba(16, 44, 33, 0.02) 50%, rgba(16, 44, 33, 0.12) 100%)",
        }}
      />
    </div>
  );
};
