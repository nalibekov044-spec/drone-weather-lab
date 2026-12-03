// 0.9.7.5 (plan medium 21): moments of inertia from a closed triangle mesh and a rough estimate for the whole drone.
// The mesh integrals use the divergence theorem over signed tetrahedra from the origin (Eberly, "Polyhedral Mass
// Properties"), for a solid of uniform density scaled to the given mass. A printed part with thin walls and sparse
// infill has its mass nearer the surface, so its inertia is somewhat higher than this solid value.

// triangles: flat array x, y, z (metres, y up). Returns volume, centroid and the inertia tensor about the centroid
// for `mass` kg (Ixx, Iyy, Izz, Ixy, Ixz, Iyz).
export function meshInertia(triangles, mass) {
  let volume = 0,
    cx = 0,
    cy = 0,
    cz = 0;
  let xx = 0,
    yy = 0,
    zz = 0,
    xy = 0,
    xz = 0,
    yz = 0;
  for (let i = 0; i + 8 < triangles.length; i += 9) {
    const ax = triangles[i],
      ay = triangles[i + 1],
      az = triangles[i + 2];
    const bx = triangles[i + 3],
      by = triangles[i + 4],
      bz = triangles[i + 5];
    const qx = triangles[i + 6],
      qy = triangles[i + 7],
      qz = triangles[i + 8];
    // Signed volume of the tetrahedron (origin, a, b, q).
    const v = (ax * (by * qz - bz * qy) - ay * (bx * qz - bz * qx) + az * (bx * qy - by * qx)) / 6;
    volume += v;
    cx += v * (ax + bx + qx) / 4;
    cy += v * (ay + by + qy) / 4;
    cz += v * (az + bz + qz) / 4;
    // Second moments of a tetrahedron with one vertex at the origin: V/10 (Σ a_i² + Σ a_i a_j).
    const second = (p, q, r) => v / 10 * (p * p + q * q + r * r + p * q + p * r + q * r);
    const mixed = (p1, q1, r1, p2, q2, r2) => v / 20 * (2 * (p1 * p2 + q1 * q2 + r1 * r2) + p1 * q2 + p2 * q1 + p1 *
      r2 + p2 * r1 + q1 * r2 + q2 * r1);
    xx += second(ax, bx, qx);
    yy += second(ay, by, qy);
    zz += second(az, bz, qz);
    xy += mixed(ax, bx, qx, ay, by, qy);
    xz += mixed(ax, bx, qx, az, bz, qz);
    yz += mixed(ay, by, qy, az, bz, qz);
  }
  if (Math.abs(volume) < 1e-12) return null;
  const sign = Math.sign(volume),
    V = Math.abs(volume);
  cx /= volume;
  cy /= volume;
  cz /= volume;
  const rho = mass / V;
  // About the origin, then moved to the centroid (parallel axis theorem).
  const Sxx = sign * xx * rho - mass * cx * cx,
    Syy = sign * yy * rho - mass * cy * cy,
    Szz = sign * zz * rho - mass * cz * cz;
  const Sxy = sign * xy * rho - mass * cx * cy,
    Sxz = sign * xz * rho - mass * cx * cz,
    Syz = sign * yz * rho - mass * cy * cz;
  return {
    volume: V,
    centroid: [cx, cy, cz],
    Ixx: Syy + Szz,
    Iyy: Sxx + Szz,
    Izz: Sxx + Syy,
    Ixy: -Sxy,
    Ixz: -Sxz,
    Iyz: -Syz
  };
}

// The whole drone, roughly: motors and propellers as points at the rotor centres (a quarter of the mass without
// battery and payload), the rest of the frame and the battery as a flat box in the middle, plus the CAD part.
// Axes: x and z horizontal, y up. Roll and pitch turn about x and z, yaw about y.
export function droneInertia({
  mass,
  batteryMass = 0,
  payload = 0,
  rotors,
  arm,
  part = null,
  partMass = 0
}) {
  const motors = Math.max(0, mass - batteryMass - partMass) * 0.25;
  const core = Math.max(0, mass - motors - partMass) + payload;
  const box = arm * 0.6,
    height = arm * 0.25;
  // Points on a circle of radius `arm`: half of Σ m r² about each horizontal axis, all of it about the vertical.
  const ring = motors * arm * arm;
  let roll = ring / 2 + core * (box * box + height * height) / 12;
  let yaw = ring + core * (box * box * 2) / 12;
  let pitch = roll;
  if (part) {
    roll += part.Ixx + partMass * (part.centroid[1] ** 2 + part.centroid[2] ** 2);
    pitch += part.Izz + partMass * (part.centroid[0] ** 2 + part.centroid[1] ** 2);
    yaw += part.Iyy + partMass * (part.centroid[0] ** 2 + part.centroid[2] ** 2);
  }
  return {
    roll,
    pitch,
    yaw
  };
}

// How fast the motors can tilt the drone: half of them at full thrust and half at hover thrust push about the arm
// (0.7 of it for the usual layouts). Returns the time to reach `degrees` from level, starting at rest.
export function tiltTime({
  inertia,
  maxThrust,
  hoverThrust,
  rotors,
  arm,
  degrees = 20
}) {
  const torque = Math.max(0, maxThrust - hoverThrust) / Math.max(1, rotors) * (rotors / 2) * arm * 0.7;
  const alpha = torque / Math.max(1e-9, inertia);
  return alpha > 0 ? Math.sqrt(2 * degrees * Math.PI / 180 / alpha) : Infinity;
}
