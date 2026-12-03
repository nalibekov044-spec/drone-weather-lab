// 0.9.7.5: values that modules outside app.js hand to the flight model (the drag table from the CFD, the inertia of
// the CAD part). app.js reads them when it builds the parameters; the modules call refresh() after a change.
export const flightExtras = {
  cfdDrag: null,
  useCfdDrag: false,
  attitudeLag: 0,
  useInertia: false,
  mesh: null,
  refresh: () => {}
};
