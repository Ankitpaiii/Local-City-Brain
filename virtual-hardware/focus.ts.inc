  // Fit the selected device and its reserves to the unobscured canvas area.
  useEffect(() => {
    const focusDevice = (event: Event) => {
      const id = (event as CustomEvent<string>).detail;
      const board = boardsRef.current.find(b => b.id === id);
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!board || !rect || !document.getElementById("vxbrain")) return;
      const available = Math.max(260, rect.width - 390);
      const factor = Math.max(.25, Math.min(1.25, available/860, (rect.height-90)/545));
      const pos = { x: available/2 - (board.x+96)*factor, y: rect.height/2 - (board.y+184)*factor };
      zoomRef.current = factor;
      panRef.current = pos;
      setZoom(factor);
      setPan(pos);
    };
    window.addEventListener("civic:focus", focusDevice);
    return () => window.removeEventListener("civic:focus", focusDevice);
  }, []);
