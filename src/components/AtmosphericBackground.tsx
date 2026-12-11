import React from "react";

export const AtmosphericBackground: React.FC = () => {
  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-0 pointer-events-none overflow-hidden bg-[#E9EFEA]"
    >
      <img
        src="/assets/aistudio/Serene_Watercolor_Lotus_Waves__1__84cf426b.png"
        alt=""
        className="w-full h-full object-cover object-center select-none"
      />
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
