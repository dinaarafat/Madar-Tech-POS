gsap.registerPlugin(ScrollTrigger);

gsap.from(".hero-title", {
  y: 80,
  opacity: 0,
  duration: 1.2,
  ease: "power3.out"
});

gsap.utils.toArray(".section").forEach((section) => {
  gsap.from(section, {
    scrollTrigger: {
      trigger: section,
      start: "top 85%"
    },
    y: 50,
    opacity: 0,
    duration: 1,
    ease: "power2.out"
  });
});