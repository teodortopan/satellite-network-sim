#include "satsim/frames/teme_ecef.hpp"

#include <Eigen/Core>
#include <cmath>

#include "satsim/time/earth_orientation.hpp"
#include "satsim/time/gmst.hpp"
#include "satsim/time/time_scales.hpp"
#include "satsim/time/utc_time.hpp"

namespace satsim::frames {

namespace {

// R3(theta) = [[cos, sin, 0], [-sin, cos, 0], [0, 0, 1]]: the Earth-fixed axes have turned by
// +theta, so a fixed inertial vector appears turned by -theta.
Eigen::Vector3d apply_earth_rotation(const Eigen::Vector3d& teme, double cos_gmst,
                                     double sin_gmst) noexcept {
  const double x = teme.x();
  const double y = teme.y();
  return {cos_gmst * x + sin_gmst * y, -sin_gmst * x + cos_gmst * y, teme.z()};
}

// ROT1(-y_p) = [[1, 0, 0], [0, cy, -sy], [0, sy, cy]] is applied first, then
// ROT2(-x_p) = [[cx, 0, sx], [0, 1, 0], [-sx, 0, cx]].
Eigen::Vector3d apply_polar_motion(const Eigen::Vector3d& pef, double cx, double sx, double cy,
                                   double sy) noexcept {
  const double x = pef.x();
  const double y1 = cy * pef.y() - sy * pef.z();
  const double z1 = sy * pef.y() + cy * pef.z();
  return {cx * x + sx * z1, y1, -sx * x + cx * z1};
}

double gmst_at(const time::UtcTime& utc, const time::EarthOrientation& earth_orientation) noexcept {
  return time::gmst_rad(time::ut1_from_utc(utc, earth_orientation.ut1_minus_utc_s));
}

}  // namespace

Eigen::Vector3d teme_to_pef(const Eigen::Vector3d& position_teme_km,
                            const time::UtcTime& ut1) noexcept {
  const double gmst = time::gmst_rad(ut1);
  return apply_earth_rotation(position_teme_km, std::cos(gmst), std::sin(gmst));
}

Eigen::Vector3d pef_to_itrf(const Eigen::Vector3d& position_pef_km, double polar_x_rad,
                            double polar_y_rad) noexcept {
  return apply_polar_motion(position_pef_km, std::cos(polar_x_rad), std::sin(polar_x_rad),
                            std::cos(polar_y_rad), std::sin(polar_y_rad));
}

TemeToEcefRotation::TemeToEcefRotation(const time::UtcTime& utc,
                                       const time::EarthOrientation& earth_orientation) noexcept
    : TemeToEcefRotation(gmst_at(utc, earth_orientation), earth_orientation) {}

TemeToEcefRotation::TemeToEcefRotation(double gmst_rad,
                                       const time::EarthOrientation& earth_orientation) noexcept
    : cos_gmst_(std::cos(gmst_rad)),
      sin_gmst_(std::sin(gmst_rad)),
      cos_polar_x_(std::cos(earth_orientation.polar_x_rad)),
      sin_polar_x_(std::sin(earth_orientation.polar_x_rad)),
      cos_polar_y_(std::cos(earth_orientation.polar_y_rad)),
      sin_polar_y_(std::sin(earth_orientation.polar_y_rad)) {}

Eigen::Vector3d TemeToEcefRotation::to_ecef(
    const Eigen::Vector3d& position_teme_km) const noexcept {
  return apply_polar_motion(apply_earth_rotation(position_teme_km, cos_gmst_, sin_gmst_),
                            cos_polar_x_, sin_polar_x_, cos_polar_y_, sin_polar_y_);
}

Eigen::Vector3d teme_to_ecef(const Eigen::Vector3d& position_teme_km, const time::UtcTime& utc,
                             const time::EarthOrientation& earth_orientation) noexcept {
  return TemeToEcefRotation(utc, earth_orientation).to_ecef(position_teme_km);
}

}  // namespace satsim::frames
