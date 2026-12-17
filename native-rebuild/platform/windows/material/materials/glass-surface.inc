// Common HLSL declarations, signed distances and pixel coverage for both panes.
R"(Texture2D desktopTexture : register(t0);
SamplerState linearClamp : register(s0);
cbuffer GlassConstants : register(b0) {
  float2 surfaceOrigin;
  float2 surfaceSize;
  float2 outputOrigin;
  float2 outputSize;
  float2 lensOrigin;
  float2 lensSize;
  float4 effect;
  float2 sampleBoundsMin;
  float2 sampleBoundsMax;
  float4 interaction; // elastic pressure, contact XY, light response
  float4 motion;      // bounded drag velocity XY; highlight position ZW
  float4 readability; // enabled, light-foreground flag, reserved ZW
  float4 optical;      // annulus inner radius, optical profile, thickness profile, corner radius
};
float2 clampSampleUv(float2 uv) {
  float2 minimum = (sampleBoundsMin - outputOrigin) / outputSize;
  float2 maximum = (sampleBoundsMax - outputOrigin) / outputSize;
  return clamp(uv, minimum, maximum);
}
float2 sampleUv(float2 samplePoint) {
  return clampSampleUv((samplePoint - outputOrigin) / outputSize);
}
)"
