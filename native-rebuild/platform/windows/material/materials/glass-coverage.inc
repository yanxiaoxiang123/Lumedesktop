// Shared HLSL edge coverage, following the material-specific rrSdf.
R"(float islandDistance(float2 p,float2 size,float shoulder,float radius) {
  float bounds=max(max(-p.x,p.x-size.x),max(-p.y,p.y-size.y));
  if(p.y<shoulder) {
    if(p.x<shoulder)return max(bounds,shoulder-length(p-float2(0,shoulder)));
    if(p.x>size.x-shoulder)return max(bounds,shoulder-length(p-float2(size.x,shoulder)));
    return bounds;
  }
  if(p.y>size.y-radius) {
    if(p.x<shoulder+radius)return max(bounds,length(p-float2(shoulder+radius,size.y-radius))-radius);
    if(p.x>size.x-shoulder-radius)return max(bounds,length(p-float2(size.x-shoulder-radius,size.y-radius))-radius);
  }
  return max(bounds,max(shoulder-p.x,p.x-size.x+shoulder));
}
float islandMorphDistance(float2 p,float2 size,float shoulder,float radius,float capsuleRadius,float mix) {
  return lerp(rrSdf(p-size*.5,size*.5,capsuleRadius),islandDistance(p,size,shoulder,radius),mix);
}
float islandCoverage(float2 p,float2 size,float shoulder,float radius,float capsuleRadius,float mix,float distance) {
  if(abs(distance)>=.708)return distance<0?1:0;
  float coverage=0;
  [unroll]for(int y=0;y<8;++y)[unroll]for(int x=0;x<8;++x)
    coverage+=islandMorphDistance(p+(float2(x,y)+.5)/8-.5,size,shoulder,radius,capsuleRadius,mix)<=0?1:0;
  return coverage/64;
}
float roundedPixelCoverage(float2 p, float2 halfSize, float radius, float distance) {
  // Integrate the actual physical pixel footprint. Only the one-pixel rim
  // needs subpixel work; interiors/shadows keep the original single sample.
  // This avoids both a binary outside branch and repeated soft edge blending.
  [branch] if (abs(distance) >= 0.708) return distance < 0.0 ? 1.0 : 0.0;
  float coverage = 0.0;
  [unroll] for (int y = 0; y < 8; ++y) {
    [unroll] for (int x = 0; x < 8; ++x) {
      float2 offset = (float2(x, y) + 0.5) / 8.0 - 0.5;
      coverage += rrSdf(p + offset, halfSize, radius) <= 0.0 ? 1.0 : 0.0;
    }
  }
  return coverage / 64.0;
}
float annularPixelCoverage(float2 p, float innerRadius, float outerRadius, float distance) {
  [branch] if (abs(distance) >= 0.708) return distance < 0.0 ? 1.0 : 0.0;
  float coverage = 0.0;
  [unroll] for (int y = 0; y < 8; ++y) {
    [unroll] for (int x = 0; x < 8; ++x) {
      float2 offset = (float2(x, y) + 0.5) / 8.0 - 0.5;
      float radial = length(p + offset);
      coverage += radial >= innerRadius && radial <= outerRadius ? 1.0 : 0.0;
    }
  }
  return coverage / 64.0;
}
)"
